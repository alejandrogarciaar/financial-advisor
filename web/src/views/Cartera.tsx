import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Details, Empty, ErrorState, LoadingCards, Section, Stat } from '@/components/common'
import type { Ceiling, PortfolioData, Position } from '@/lib/api'
import { money, millions, pct, shortDate, signedMoney, tone } from '@/lib/format'
import { usePortfolio } from '@/lib/queries'
import { cn } from '@/lib/utils'

export function Cartera() {
  const q = usePortfolio()
  if (q.isPending) return <LoadingCards count={6} className="sm:grid-cols-2" />
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  return (
    <div className="space-y-8">
      <Totals d={d} />
      <Positions positions={d.positions} />
      <Ceilings ceilings={d.ceilings} />
      <RealizedList d={d} />
    </div>
  )
}

function Totals({ d }: { d: PortfolioData }) {
  const t = d.totals
  return (
    <div className="space-y-3">
      <Card className="overflow-hidden">
        <CardContent className="space-y-1">
          <div className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Total a la fecha</div>
          <div className={cn('text-3xl font-semibold tracking-tight sm:text-4xl', tone(t.total_cop))}>
            {signedMoney(t.total_cop)}
          </div>
          <div className="text-muted-foreground text-sm">
            En cartera <span className={tone(t.unrealized_cop)}>{signedMoney(t.unrealized_cop)}</span>
            {t.unrealized_pct != null && <span className={tone(t.unrealized_pct)}> ({pct(t.unrealized_pct)})</span>}
            {' · '}realizado <span className={tone(t.realized_cop)}>{signedMoney(t.realized_cop)}</span>
          </div>
          {t.partial && <div className="text-warn text-xs">⚠️ Sin las acciones que no tienen precio ahora.</div>}
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Valor de mercado" value={money(t.value_cop)} />
        <Stat label="Invertido" value={money(t.invested_cop)} />
      </div>
    </div>
  )
}

function Positions({ positions }: { positions: Position[] }) {
  return (
    <Section title="Mi cartera" description="Ganancia neta de una comisión de venta hipotética.">
      {positions.length === 0 ? (
        <Empty>Sin posiciones abiertas.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {positions.map((p) => (
            <Card key={p.ticker} size="sm">
              <CardContent className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{p.label}</div>
                    <div className="text-muted-foreground text-xs">
                      {p.shares} acc · {p.sector}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={cn('text-2xl leading-none font-semibold tabular-nums', tone(p.return_pct))}>
                      {pct(p.return_pct)}
                    </div>
                    <div className={cn('mt-1 text-xs font-medium tabular-nums', tone(p.return_pct))}>
                      {signedMoney(p.gain_cop)}
                    </div>
                  </div>
                </div>
                <div className="text-muted-foreground grid grid-cols-3 gap-2 text-xs">
                  <div>
                    Precio prom.
                    <div className="text-foreground text-base font-semibold tabular-nums">{money(p.avg_price_cop)}</div>
                  </div>
                  <div className="text-center">
                    Precio hoy
                    <div className="text-foreground text-base tabular-nums">{money(p.current_price_cop)}</div>
                  </div>
                  <div className="text-right">
                    Valor
                    <div className="text-foreground text-base tabular-nums">{money(p.current_value_cop)}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </Section>
  )
}

function Ceilings({ ceilings }: { ceilings: Ceiling[] }) {
  return (
    <Section
      title="🔁 Tope de compra"
      description="Máximo para comprar: 5% por debajo de tu costo promedio si la tienes, o de tu precio de salida neto si la vendiste completa."
    >
      {ceilings.length === 0 ? (
        <Empty>Sin topes todavía.</Empty>
      ) : (
        <Card size="sm">
          <CardContent className="divide-y">
            {ceilings.map((c) => {
              const below = c.gap != null && c.gap < 0
              return (
                <div key={c.ticker} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{c.label}</span>
                      <Badge variant={c.basis === 'costo promedio' ? 'secondary' : 'outline'}>
                        {c.basis === 'costo promedio' ? 'En cartera' : `Vendida ${shortDate(c.exit_date)}`}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground mt-0.5 text-xs">
                      Tope {money(c.ceiling_cop)} · {c.basis === 'costo promedio' ? 'costo' : 'salida'} {money(c.reference_cop)} · hoy{' '}
                      {money(c.price_cop)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className={cn('text-sm font-semibold', c.gap == null ? '' : below ? 'text-gain' : 'text-loss')}>
                      {pct(c.gap)}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {c.gap == null ? 'sin precio' : below ? '🟢 debajo' : '🔴 encima'}
                    </div>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}
    </Section>
  )
}

function RealizedList({ d }: { d: PortfolioData }) {
  const c = d.commissions
  return (
    <Section title="💵 Ganancias realizadas" description={`Total ${signedMoney(d.totals.realized_cop)}`}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {d.realized.map((r) => (
          <Card key={r.ticker} size="sm">
            <CardContent className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">{r.label}</div>
                <div className="text-muted-foreground text-xs">
                  {r.shares_sold} acc · última {shortDate(r.last_sale_date)}
                </div>
              </div>
              <div className="text-right">
                <div className={cn('font-semibold', tone(r.realized_gain_cop))}>{signedMoney(r.realized_gain_cop)}</div>
                <div className={cn('text-xs', tone(r.realized_gain_pct))}>{pct(r.realized_gain_pct)}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Details title="💸 Comisiones pagadas">
        <p>
          {money(c.total_commission_cop)} en {c.num_purchases} compras y {c.num_sales} ventas ({pct(c.pct_of_invested)}{' '}
          de lo invertido). Promedio {money(c.avg_commission_cop)} por operación. Volumen comprado total{' '}
          {millions(c.total_invested_cop)}.
        </p>
      </Details>
    </Section>
  )
}
