"""API del Portafolio para el frontend JS (`web/`) — reemplazo de la pestaña "💰 Portafolio" de
Streamlit (pedido del usuario 2026-11-30: interfaz fluida, responsive para el celular). Corre solo
en la Mac / red local (no hay deploy público de esto: registra compras y ventas reales).

No reimplementa ningún cálculo: todo sale de `src.portfolio` (paquete `portfolio`) y de
`src.trading_plan`, igual que la pestaña de Streamlit. Lo que agrega es la concurrencia:

- Precios: cada ticker se pide en un hilo aparte (yfinance es bloqueante), todos en paralelo, con
  un tope de pedidos simultáneos (`_FETCH_LIMIT`) para no martillar a Yahoo. Un caché con TTL y
  "single-flight": si dos pedidos llegan juntos por el mismo ticker, el segundo espera al primero
  en vez de duplicar la llamada. Si Yahoo falla, se devuelve el último precio conocido.
- Escrituras (registrar compra/venta): un candado de proceso (`asyncio.Lock`) más un candado de
  archivo (`fcntl.flock` sobre `portfolio_data/.write.lock`) para que dos registros simultáneos —
  dos pestañas, el celular y la Mac — nunca se pisen: cada uno relee el JSON DENTRO del candado,
  agrega su fila y guarda. Streamlit y el bot de Telegram todavía no toman ese candado.

Arranque: `./venv/bin/python -m uvicorn api.main:app --host 0.0.0.0 --port 8502`
(o `scripts/run_web.sh`). Sirve también el frontend compilado (`web/dist`)."""

from __future__ import annotations

import asyncio
import fcntl
import math
import time
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable, Literal

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from src.config import PORTFOLIO_CDI_SECTOR, PORTFOLIO_CDI_TICKERS
from src.data import yfinance_client
from src.portfolio import (
    DATA_DIR,
    buy_ceiling_summary,
    commission_summary,
    load_purchases,
    load_sales,
    realized_gains_summary,
    save_purchases,
    save_sales,
    summarize_by_ticker,
    validate_purchases,
    validate_sales,
)
from src.trading_plan import (
    COMMISSION_MIN_COP,
    COMMISSION_RATE,
    allocation_rows,
    cycle_cash,
    load_plan,
    position_start_date,
    rebuy_levels,
    reinvest_plan,
    runner_level,
    sale_levels,
)

ROOT = Path(__file__).resolve().parent.parent
WEB_DIST = ROOT / "web" / "dist"
TICKERS = list(PORTFOLIO_CDI_TICKERS)

app = FastAPI(title="Portafolio", docs_url="/api/docs", openapi_url="/api/openapi.json")


# --------------------------------------------------------------------------- concurrencia: lecturas

_FETCH_LIMIT = asyncio.Semaphore(8)


class AsyncTTLCache:
    """Caché async con TTL y single-flight. `fn` es bloqueante (red) y corre en un hilo."""

    def __init__(self, ttl_seconds: float, timeout_seconds: float = 20):
        self.ttl = ttl_seconds
        self.timeout = timeout_seconds
        self._values: dict[str, tuple[float, Any]] = {}
        self._inflight: dict[str, asyncio.Future] = {}

    async def get(self, key: str, fn: Callable[[], Any]) -> Any:
        hit = self._values.get(key)
        if hit and time.monotonic() - hit[0] < self.ttl:
            return hit[1]
        fut = self._inflight.get(key)
        if fut is None:
            # Sin await entre el get y el set: en un solo event loop esto es atómico.
            fut = asyncio.ensure_future(self._load(key, fn))
            self._inflight[key] = fut
        return await asyncio.shield(fut)

    async def _load(self, key: str, fn: Callable[[], Any]) -> Any:
        try:
            async with _FETCH_LIMIT:
                value = await asyncio.wait_for(asyncio.to_thread(fn), self.timeout)
            if value is not None:
                self._values[key] = (time.monotonic(), value)
                return value
        except Exception as exc:  # red caída, Yahoo sin datos, timeout
            print(f"[api] fallo trayendo {key}: {type(exc).__name__}: {exc}")
        finally:
            self._inflight.pop(key, None)
        stale = self._values.get(key)
        return stale[1] if stale else None


_prices = AsyncTTLCache(ttl_seconds=60)
_history = AsyncTTLCache(ttl_seconds=3600, timeout_seconds=40)


def _fetch_price(ticker: str) -> float | None:
    quote, _ = yfinance_client.get_quote(PORTFOLIO_CDI_TICKERS[ticker])
    price = quote.get("price")
    return float(price) if price else None


def _fetch_daily(ticker: str) -> list[dict]:
    rows, _ = yfinance_client.get_historical_prices_multi_timeframe(PORTFOLIO_CDI_TICKERS[ticker], "1d")
    return rows or []


async def get_prices(tickers: list[str]) -> dict[str, float | None]:
    tickers = list(dict.fromkeys(tickers))
    values = await asyncio.gather(*(_prices.get(t, lambda t=t: _fetch_price(t)) for t in tickers))
    return dict(zip(tickers, values))


async def get_histories(tickers: list[str]) -> dict[str, list[dict]]:
    values = await asyncio.gather(*(_history.get(t, lambda t=t: _fetch_daily(t)) for t in tickers))
    return {t: v or [] for t, v in zip(tickers, values)}


# --------------------------------------------------------------------------- concurrencia: escrituras

_write_lock = asyncio.Lock()
_LOCK_FILE = Path(DATA_DIR) / ".write.lock"


@contextmanager
def _file_lock():
    _LOCK_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(_LOCK_FILE, "w") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh, fcntl.LOCK_UN)


# --------------------------------------------------------------------------- serialización

def _clean(value: Any) -> Any:
    """Valor de pandas/numpy -> JSON: NaN/NaT -> None, fechas -> ISO, escalares numpy -> Python."""
    if value is None or isinstance(value, (str, bool, list, dict)):
        return value
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if hasattr(value, "item"):  # numpy scalar
        value = value.item()
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _records(df: pd.DataFrame) -> list[dict]:
    if df is None or df.empty:
        return []
    return [{k: _clean(v) for k, v in row.items()} for row in df.to_dict("records")]


def label(ticker: str) -> str:
    return "CSPX" if ticker == "CSPXCO" else (ticker[:-2] if ticker.endswith("CO") else ticker)


# --------------------------------------------------------------------------- endpoints

@app.get("/api/meta")
def meta() -> dict:
    return {
        "tickers": [{"ticker": t, "label": label(t), "sector": PORTFOLIO_CDI_SECTOR.get(t)} for t in TICKERS],
        "commission": {"rate": COMMISSION_RATE, "min_cop": COMMISSION_MIN_COP},
    }


@app.get("/api/portfolio")
async def portfolio() -> dict:
    purchases, sales = load_purchases(), load_sales()
    held = summarize_by_ticker(purchases, sales, {})
    ceilings = buy_ceiling_summary(purchases, sales)
    wanted = list(held["ticker"]) if not held.empty else []
    wanted += list(ceilings["ticker"]) if not ceilings.empty else []
    prices = await get_prices(wanted)
    valid = {t: p for t, p in prices.items() if p is not None}

    summary = summarize_by_ticker(purchases, sales, valid)
    positions = []
    for r in _records(summary):
        net = r.get("net_current_value_cop")
        positions.append({
            **r,
            "label": label(r["ticker"]),
            "sector": PORTFOLIO_CDI_SECTOR.get(r["ticker"]),
            "gain_cop": (net - r["invested_cop"]) if net is not None else None,
        })

    valued = [p for p in positions if p["current_value_cop"] is not None]
    invested_valued = sum(p["invested_cop"] for p in valued)
    unrealized = (sum(p["net_current_value_cop"] for p in valued) - invested_valued) if valued else None
    realized = realized_gains_summary(purchases, sales)
    realized_total = float(realized["realized_gain_cop"].sum()) if not realized.empty else 0.0

    ceiling_rows = []
    for c in _records(ceilings):
        price = valid.get(c["ticker"])
        ceiling_rows.append({
            **c,
            "label": label(c["ticker"]),
            "price_cop": price,
            "gap": (price / c["ceiling_cop"] - 1) if price else None,
        })

    return {
        "as_of": datetime.now().isoformat(timespec="seconds"),
        "totals": {
            "invested_cop": float(summary["invested_cop"].sum()) if not summary.empty else 0.0,
            "value_cop": sum(p["current_value_cop"] for p in valued) if valued else None,
            "unrealized_cop": unrealized,
            "unrealized_pct": (unrealized / invested_valued) if unrealized is not None and invested_valued else None,
            "realized_cop": realized_total,
            "total_cop": (unrealized + realized_total) if unrealized is not None else None,
            "partial": len(valued) < len(positions),
        },
        "positions": sorted(positions, key=lambda p: p["current_value_cop"] or 0, reverse=True),
        "ceilings": ceiling_rows,
        "realized": [{**r, "label": label(r["ticker"])} for r in _records(realized)],
        "commissions": {k: _clean(v) for k, v in commission_summary(purchases, sales).items()},
    }


@app.get("/api/plan")
async def plan_view(mode: Literal["base", "agresiva"] = Query("base")) -> dict:
    plan = load_plan()
    purchases, sales = load_purchases(), load_sales()
    tickers = [a["symbol"] for a in plan["base_allocation"]]
    prices, history = await asyncio.gather(get_prices(tickers), get_histories(tickers))

    summary = summarize_by_ticker(purchases, sales, {t: p for t, p in prices.items() if p})
    held = {r.ticker: (int(r.shares), float(r.avg_price_cop)) for r in summary.itertuples() if r.ticker in tickers} if not summary.empty else {}
    rows = allocation_rows(plan, mode, prices, held)

    ceilings = buy_ceiling_summary(purchases, sales)
    sold_out = (
        {c["ticker"]: c for c in _records(ceilings) if c["basis"] == "venta neta" and c["ticker"] in tickers and c["ticker"] not in held}
        if not ceilings.empty else {}
    )

    allocation = []
    for r in rows:
        last = history[r["ticker"]][-20:]
        vol_shares = sum(h["volume"] for h in last) / len(last) if last else None
        vol_cop = sum(h["volume"] * h["close"] for h in last) / len(last) if last else None
        allocation.append({**{k: _clean(v) for k, v in r.items()}, "label": label(r["ticker"]),
                           "sold_out": r["ticker"] in sold_out,
                           "volume_shares": vol_shares, "volume_cop": vol_cop})

    positions = []
    for r in rows:
        t = r["ticker"]
        shares, avg = held.get(t, (0, None))
        if not shares:
            continue
        rule = plan["sale_plan"]["by_ticker"].get(t, {})
        levels = sale_levels(plan, t, avg, shares, r["price_cop"])
        ups = [lv for lv in levels if lv["kind"] == "venta"]
        runner = None
        if ups:
            start = position_start_date(purchases, sales, t)
            highs = [h["high"] for h in history[t] if start and str(h["date"])[:10] >= str(start)]
            runner = runner_level(plan, t, avg, ups[-1]["shares"], max(highs) if highs else None, r["price_cop"])
        positions.append({
            "ticker": t, "label": label(t), "shares": shares, "avg_cost_cop": avg, "price_cop": r["price_cop"],
            "levels": [{k: _clean(v) for k, v in lv.items()} for lv in levels],
            "runner": {k: _clean(v) for k, v in runner.items()} if runner else None,
            "rebalance_above_percent": rule.get("rebalance_above_percent"),
            "weight_now": ((r["held_value_cop"] or 0) / sum(x["held_value_cop"] or 0 for x in rows))
            if rule.get("rebalance_above_percent") and sum(x["held_value_cop"] or 0 for x in rows) else None,
        })

    waiting, rebuys = set(), []
    for r in rows:
        c = sold_out.get(r["ticker"])
        if c is None:
            continue
        levels = rebuy_levels(plan, r["ticker"], c["ceiling_cop"], r["budget_cop"], r["price_cop"])
        if not levels or not levels[0]["reached"]:
            waiting.add(r["ticker"])
        rebuys.append({
            "ticker": r["ticker"], "label": label(r["ticker"]), "exit_date": c["exit_date"],
            "reference_cop": c["ceiling_cop"], "price_cop": r["price_cop"],
            "levels": [{k: _clean(v) for k, v in lv.items()} for lv in levels],
        })

    cash = cycle_cash(plan, purchases, sales)
    reinvest = reinvest_plan(plan, mode, cash, prices, held, waiting) if cash > 0 else []

    return {
        "as_of": datetime.now().isoformat(timespec="seconds"),
        "plan": {k: plan.get(k) for k in ("plan_name", "objective", "market", "capital_total", "start_date", "disclaimer",
                                           "execution_rules", "new_stock_filter")},
        "aggressive_description": plan["aggressive_allocation"]["description"],
        "general_rules": plan["sale_plan"]["general_rules"],
        "allocation": allocation,
        "positions": positions,
        "rebuys": rebuys,
        "never_bought": [t for t in tickers if t not in held and t not in sold_out],
        "cash_cop": cash,
        "reinvest": sorted(({**{k: _clean(v) for k, v in r.items()}, "label": label(r["ticker"])} for r in reinvest),
                           key=lambda r: r["gap_cop"], reverse=True),
    }


@app.get("/api/movements")
def movements() -> dict:
    def rows(df: pd.DataFrame, kind: str) -> list[dict]:
        out = []
        for i, r in enumerate(_records(df)):
            out.append({**r, "id": f"{kind}-{i}", "kind": kind, "label": label(r["ticker"]),
                        "total_cop": r["shares"] * r["price_cop"] + (r["commission_cop"] if kind == "compra" else -r["commission_cop"])})
        return out

    items = rows(load_purchases(), "compra") + rows(load_sales(), "venta")
    items.sort(key=lambda r: (r["date"], r.get("time") or ""), reverse=True)
    return {"items": items}


class MovementIn(BaseModel):
    ticker: str
    shares: int = Field(gt=0)
    price_cop: float = Field(gt=0)
    commission_cop: float = Field(ge=0)
    date: date
    time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")


def _append(kind: str, m: MovementIn) -> dict:
    if m.ticker not in PORTFOLIO_CDI_TICKERS:
        raise HTTPException(422, f"Ticker desconocido: {m.ticker}")
    if m.date > date.today():
        raise HTTPException(422, "La fecha no puede ser futura.")
    row = m.model_dump()
    if not row["time"]:
        row.pop("time")
    with _file_lock():
        purchases, sales = load_purchases(), load_sales()
        if kind == "compra":
            new = pd.concat([purchases, pd.DataFrame([row])], ignore_index=True)
            errors = validate_purchases(new, TICKERS)
        else:
            new = pd.concat([sales, pd.DataFrame([row])], ignore_index=True)
            errors = validate_sales(new, TICKERS, purchases)
        if errors:
            raise HTTPException(422, " ".join(errors))
        # save_* también sincroniza al repo `portfolio` (git push): puede tardar unos segundos.
        (save_purchases if kind == "compra" else save_sales)(new)
    return {"ok": True, "kind": kind, **{k: _clean(v) for k, v in row.items()}}


@app.post("/api/purchases")
async def add_purchase(m: MovementIn) -> dict:
    async with _write_lock:
        return await asyncio.to_thread(_append, "compra", m)


@app.post("/api/sales")
async def add_sale(m: MovementIn) -> dict:
    async with _write_lock:
        return await asyncio.to_thread(_append, "venta", m)


# --------------------------------------------------------------------------- frontend compilado

if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        file = WEB_DIST / path
        if path and file.is_file() and WEB_DIST in file.resolve().parents:
            return FileResponse(file)
        # index.html nunca en caché: apunta a los bundles con hash del último build, así una
        # versión nueva llega sola al celular sin tener que borrar la caché del navegador.
        return FileResponse(WEB_DIST / "index.html", headers={"Cache-Control": "no-cache"})
