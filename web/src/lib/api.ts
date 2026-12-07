// Cliente de la API FastAPI (`api/main.py`). Mismo origen en producción; proxy de Vite en dev.

export type Ticker = { ticker: string; label: string; sector: string | null }
export type Meta = { tickers: Ticker[]; commission: { rate: number; min_cop: number } }

export type Position = {
  ticker: string
  label: string
  sector: string | null
  shares: number
  avg_price_cop: number
  invested_cop: number
  current_price_cop: number | null
  current_value_cop: number | null
  net_current_value_cop: number | null
  return_pct: number | null
  gain_cop: number | null
}

export type Ceiling = {
  ticker: string
  label: string
  basis: 'costo promedio' | 'venta neta'
  reference_cop: number
  ceiling_cop: number
  shares_held_now: number
  exit_date: string | null
  net_proceeds_cop: number | null
  realized_gain_cop: number | null
  price_cop: number | null
  gap: number | null
}

export type Realized = {
  ticker: string
  label: string
  shares_sold: number
  last_sale_date: string
  avg_buy_price_cop: number
  net_sale_price_cop: number
  net_proceeds_cop: number
  realized_gain_cop: number
  realized_gain_pct: number
  avg_holding_days: number | null
}

export type PortfolioData = {
  as_of: string
  totals: {
    invested_cop: number
    value_cop: number | null
    unrealized_cop: number | null
    unrealized_pct: number | null
    realized_cop: number
    total_cop: number | null
    partial: boolean
  }
  positions: Position[]
  ceilings: Ceiling[]
  realized: Realized[]
  commissions: {
    num_purchases: number
    num_sales: number
    total_commission_cop: number
    total_invested_cop: number
    pct_of_invested: number | null
    avg_commission_cop: number | null
  }
}

export type Allocation = {
  ticker: string
  label: string
  name: string
  weight: number
  budget_cop: number
  price_cop: number | null
  shares_for_budget: number | null
  cost_for_budget_cop: number | null
  shares_held: number
  held_value_cop: number | null
  gap_cop: number | null
  shares_missing: number
  sold_out: boolean
  volume_shares: number | null
  volume_cop: number | null
}

export type Level = {
  kind: 'venta' | 'compra'
  mult: number
  price_cop: number
  pct: number
  shares: number | null
  new_avg_cop?: number | null
  cost_cop?: number | null
  distance: number | null
  reached: boolean | null
}

export type Runner = {
  pct: number
  shares: number | null
  activation_mult: number
  activation_cop: number
  drop: number
  active: boolean
  high_cop: number | null
  stop_cop: number | null
  triggered: boolean
}

export type PlanPosition = {
  ticker: string
  label: string
  shares: number
  avg_cost_cop: number
  price_cop: number | null
  levels: Level[]
  runner: Runner | null
  rebalance_above_percent: number | null
  weight_now: number | null
}

export type RebuyLevel = {
  mult: number
  pct: number
  price_cop: number
  amount_cop: number
  shares: number
  cost_cop: number
  distance: number | null
  reached: boolean | null
}

export type Rebuy = {
  ticker: string
  label: string
  exit_date: string
  reference_cop: number
  price_cop: number | null
  levels: RebuyLevel[]
}

export type PlanData = {
  as_of: string
  plan: {
    plan_name: string
    objective: string
    market: string
    capital_total: number
    start_date: string
    disclaimer: string
    execution_rules: string[]
    new_stock_filter: string[]
  }
  aggressive_description: string
  general_rules: string[]
  allocation: Allocation[]
  positions: PlanPosition[]
  rebuys: Rebuy[]
  never_bought: string[]
  pending_weight: string[]
}

export type Movement = {
  id: string
  kind: 'compra' | 'venta'
  ticker: string
  label: string
  shares: number
  price_cop: number
  commission_cop: number
  date: string
  time: string | null
  total_cop: number
}

export type MovementIn = {
  ticker: string
  shares: number
  price_cop: number
  commission_cop: number
  date: string
  time: string | null
}

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
      else if (Array.isArray(body.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join(' · ')
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(detail)
  }
  return res.json() as Promise<T>
}

export type ProjectionPosition = {
  ticker: string
  label: string
  kind: 'stock' | 'btc' | 'etf'
  underlying: string | null
  shares: number
  invested_cop: number
  value_cop: number | null
  price_usd: number | null
  target_mean_usd: number | null
  upside_mean: number | null
  upside_low: number | null
  upside_high: number | null
  analysts: number | null
  recommendation: string | null
}

export type ProjectionData = {
  as_of: string
  btc_usd: number | null
  positions: ProjectionPosition[]
}

export const api = {
  meta: () => request<Meta>('/api/meta'),
  portfolio: () => request<PortfolioData>('/api/portfolio'),
  plan: (mode: 'base' | 'agresiva') => request<PlanData>(`/api/plan?mode=${mode}`),
  projection: () => request<ProjectionData>('/api/projection'),
  movements: () => request<{ items: Movement[] }>('/api/movements'),
  addMovement: (kind: 'compra' | 'venta', body: MovementIn) =>
    request<{ ok: true }>(kind === 'compra' ? '/api/purchases' : '/api/sales', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
}
