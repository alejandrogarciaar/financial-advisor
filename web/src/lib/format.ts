// Formato colombiano: punto de miles, coma decimal. La moneda (COP) se dice una vez por pantalla.

const int = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })
const pct1 = new Intl.NumberFormat('es-CO', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})
const pct0 = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 0 })
const pct0Signed = new Intl.NumberFormat('es-CO', {
  style: 'percent',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
})

export const money = (v: number | null | undefined) => (v == null ? '—' : `$${int.format(v)}`)

export const signedMoney = (v: number | null | undefined) =>
  v == null ? '—' : `${v >= 0 ? '+' : '−'}$${int.format(Math.abs(v))}`

/** Millones compactos para tarjetas chicas: $23,8 M */
export const millions = (v: number | null | undefined) =>
  v == null
    ? '—'
    : `$${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 }).format(v / 1_000_000)} M`

export const pct = (v: number | null | undefined) => (v == null ? '—' : pct1.format(v))
export const pctPlain = (v: number | null | undefined) => (v == null ? '—' : pct0.format(v))
export const multPct = (mult: number) => pct0Signed.format(mult - 1)
export const num = (v: number | null | undefined) => (v == null ? '—' : int.format(v))

export const tone = (v: number | null | undefined) =>
  v == null ? 'text-muted-foreground' : v >= 0 ? 'text-gain' : 'text-loss'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const shortDate = (iso: string | null | undefined) => {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

export const timeAgo = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'hace un momento'
  const m = Math.round(s / 60)
  return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`
}

export const commissionFor = (amount: number, rate: number, min: number) =>
  amount > 0 ? Math.max(min, Math.round(amount * rate * 100) / 100) : 0
