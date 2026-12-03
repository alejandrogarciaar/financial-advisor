"""Plan de compra y venta del usuario (`portfolio_data/plan_compra_venta.json`) — cómputo puro.

El plan lo definió el usuario (pegado el 2026-11-25, 80 M COP repartidos en 8 CDIs de la BVC;
capital subido a 200 M el 2026-11-26 — siempre se lee de `capital_total`).
Acá solo se traduce a números: cuántas acciones comprar por ticker con el capital asignado, y en
qué precios en COP caen los tramos de venta y las recompras para promediar a la baja según el costo promedio
real (P) de cada posición. NO es una señal validada fuera de muestra: son reglas del usuario.
"""

import json
import math
from pathlib import Path

PLAN_FILE = Path(__file__).resolve().parent.parent / "portfolio_data" / "plan_compra_venta.json"

# Trii: 0,125% + IVA 19% = 0,14875% del monto, con mínimo de 7.437,50 COP por operación.
COMMISSION_RATE = 0.0014875
COMMISSION_MIN_COP = 7437.5


def load_plan(path: Path = PLAN_FILE) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def commission_cop(amount_cop: float) -> float:
    return max(COMMISSION_MIN_COP, amount_cop * COMMISSION_RATE)


def weights(plan: dict, mode: str) -> dict[str, float]:
    """`mode`: "base" | "agresiva". Pesos en fracción (suman 1)."""
    if mode == "agresiva":
        w = plan["aggressive_allocation"]["weights_percent"]
    else:
        w = {a["symbol"]: a["weight_percent"] for a in plan["base_allocation"]}
    return {t: p / 100 for t, p in w.items() if p is not None}


def pending_weight_tickers(plan: dict) -> list[str]:
    """Acciones del plan con peso pendiente (`weight_percent: null`): tienen niveles de venta y
    de promediar, pero no entran en la meta de compra ni en los pesos (p. ej. IBIT, decisión del
    usuario 2026-12-03)."""
    return [a["symbol"] for a in plan["base_allocation"] if a.get("weight_percent") is None]


def shares_for_budget(budget_cop: float, price_cop: float | None) -> int | None:
    """Máximo de acciones enteras que alcanza el presupuesto, comisión de compra incluida."""
    if not price_cop or price_cop <= 0:
        return None
    n = math.floor(budget_cop / price_cop)
    while n > 0 and n * price_cop + commission_cop(n * price_cop) > budget_cop:
        n -= 1
    return n


def allocation_rows(plan: dict, mode: str, prices: dict, held: dict) -> list[dict]:
    """Una fila por ticker del plan. `held`: {ticker: (acciones, costo promedio)}."""
    names = {a["symbol"]: a["instrument"] for a in plan["base_allocation"]}
    rows = []
    for ticker, w in weights(plan, mode).items():
        budget = plan["capital_total"] * w
        price = prices.get(ticker)
        shares_held, _ = held.get(ticker, (0, None))
        held_value = shares_held * price if price else None
        to_buy = shares_for_budget(budget, price)
        gap = budget - held_value if held_value is not None else None
        rows.append({
            "ticker": ticker, "name": names.get(ticker, ticker), "weight": w, "budget_cop": budget,
            "price_cop": price, "shares_for_budget": to_buy,
            "cost_for_budget_cop": (to_buy * price + commission_cop(to_buy * price)) if to_buy else None,
            "shares_held": shares_held, "held_value_cop": held_value, "gap_cop": gap,
            "shares_missing": shares_for_budget(gap, price) if gap and gap > 0 else 0,
        })
    return rows


def sale_levels(plan: dict, ticker: str, base_price: float, shares: int, current_price: float | None) -> list[dict]:
    """Niveles de venta (sobre P) y de compra para promediar a la baja (bajo P), en COP. `shares`
    reparte los % sobre la posición actual (0 si todavía no se compró — solo se muestran precios)."""
    rule = plan["sale_plan"]["by_ticker"].get(ticker, {})
    out = []
    # Reparto acumulado: redondear cada tramo por separado puede sumar más o menos que la
    # posición (p. ej. 3 acciones al 25/25/50 → 1/1/2 = 4); así los tramos siempre suman `shares`.
    cum_pct, cum_shares = 0, 0
    for mult, pct in rule.get("take_profit", []):
        cum_pct += pct
        n = None
        if shares:
            target = round(shares * cum_pct / 100 + 1e-9)
            n, cum_shares = target - cum_shares, target
        out.append({"kind": "venta", "mult": mult, "price_cop": base_price * mult, "pct": pct,
                    "action": f"Vender {pct}% de la posición", "shares": n})
    # Sin ventas en pérdida (decisión del usuario, 2026-11-25): al caer a P × nivel se COMPRA el %
    # indicado de la posición que haya en ese momento, y se muestra cómo queda el costo promedio.
    # Un nivel puede traer un 3.er valor: acciones FIJAS a comprar (p. ej. MSFT [0.88, 50, 3]),
    # en vez del % de la posición (decisión del usuario, 2026-12-01).
    held_now, avg_now = shares, base_price
    for mult, pct, *fixed in rule.get("average_down", []):
        fixed_n = int(fixed[0]) if fixed else None
        price = base_price * mult
        lvl = {"kind": "compra", "mult": mult, "price_cop": price, "pct": pct,
               "action": f"Comprar {fixed_n} acciones" if fixed_n else f"Comprar {pct}% más",
               "shares": fixed_n, "cost_cop": None, "new_avg_cop": None}
        if shares:
            n = fixed_n or max(1, round(held_now * pct / 100))
            cost = n * price + commission_cop(n * price)
            avg_now = (held_now * avg_now + cost) / (held_now + n)
            held_now += n
            lvl.update(shares=n, cost_cop=cost, new_avg_cop=avg_now)
        out.append(lvl)
    for lvl in out:
        lvl["distance"] = (lvl["price_cop"] / current_price - 1) if current_price else None
        if current_price is None:
            lvl["reached"] = None
        elif lvl["kind"] == "venta":
            lvl["reached"] = current_price >= lvl["price_cop"]
        else:
            lvl["reached"] = current_price <= lvl["price_cop"]
    return out


def position_start_date(purchases, sales, ticker: str):
    """Fecha en que arrancó la posición ACTUAL de `ticker` (la última vez que pasó de 0 a >0
    acciones), o `None` si no hay acciones. Mismo orden que el ledger de costo promedio: por
    fecha, luego hora si existe, compra antes que venta."""
    events = []
    for df, kind in ((purchases, 0), (sales, 1)):
        if df is None or df.empty:
            continue
        for r in df[df["ticker"] == ticker].itertuples():
            t = getattr(r, "time", None)
            events.append((r.date, t if isinstance(t, str) else "", kind, int(r.shares)))
    held, start = 0, None
    for d, _, kind, n in sorted(events):
        if kind == 0:
            if held == 0:
                start = d
            held += n
        else:
            held -= n
    return start if held > 0 else None


def runner_level(plan: dict, ticker: str, avg_cost: float, runner_shares: int | None,
                 high_since_start: float | None, current_price: float | None) -> dict | None:
    """El último tramo de venta sin techo: se activa cuando el precio (máximo desde que arrancó la
    posición) toca el PENÚLTIMO objetivo; desde ahí se vende solo si cae `trailing_drop_percent`
    desde ese máximo, con piso en costo × (1 + min_gain) — nunca en pérdida."""
    tps = plan["sale_plan"]["by_ticker"].get(ticker, {}).get("take_profit", [])
    cfg = plan["sale_plan"].get("runner")
    if len(tps) < 2 or not cfg:
        return None
    activation = avg_cost * tps[-2][0]
    floor = avg_cost * (1 + cfg["min_gain_over_cost_percent"] / 100)
    high = max(x for x in (high_since_start, current_price) if x) if (high_since_start or current_price) else None
    active = bool(high and high >= activation)
    stop = max(high * (1 - cfg["trailing_drop_percent"] / 100), floor) if active else None
    return {
        "pct": tps[-1][1], "shares": runner_shares, "activation_mult": tps[-2][0], "activation_cop": activation,
        "drop": cfg["trailing_drop_percent"] / 100, "active": active, "high_cop": high, "stop_cop": stop,
        "triggered": bool(active and current_price and current_price <= stop),
    }




def rebuy_levels(plan: dict, ticker: str, reference_cop: float, budget_cop: float,
                 current_price: float | None) -> list[dict]:
    """Niveles de recompra de una acción del plan que se vendió COMPLETA (regla del usuario,
    2026-11-30): los mismos multiplicadores de `average_down` de ese ticker, pero sobre el precio
    de salida neto (`reference_cop`, ver `buy_ceiling_summary()`) en vez del costo promedio, y con
    `budget_cop` (su monto objetivo) repartido según el % de cada nivel. Acciones enteras con
    comisión incluida."""
    out = []
    for mult, pct, *_ in plan["sale_plan"]["by_ticker"].get(ticker, {}).get("average_down", []):
        price = reference_cop * mult
        amount = budget_cop * pct / 100
        n = shares_for_budget(amount, price) or 0
        out.append({
            "mult": mult, "pct": pct, "price_cop": price, "amount_cop": amount, "shares": n,
            "cost_cop": n * price + commission_cop(n * price) if n else 0.0,
            "distance": (price / current_price - 1) if current_price else None,
            "reached": (current_price <= price) if current_price else None,
        })
    return out
