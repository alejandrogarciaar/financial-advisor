import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Details, Empty, ErrorState, LevelRow, LoadingCards, Rules, Section, Stat } from '@/components/common'
import type { Allocation, PlanData, PlanPosition, Rebuy } from '@/lib/api'
import { millions, money, multPct, num, pct, pctPlain, shortDate } from '@/lib/format'
import { usePlan } from '@/lib/queries'
import { cn } from '@/lib/utils'

type Mode = 'base' | 'agresiva'

export function Plan() {
  const [mode, setMode] = useState<Mode>('base')
  const q = usePlan(mode)

  const header = (
    <ToggleGroup
      value={[mode]}
      onValueChange={(v: string[]) => v[0] && setMode(v[0] as Mode)}
      variant="outline"
      size="sm"
    >
      <ToggleGroupItem value="base">Base</ToggleGroupItem>
      <ToggleGroupItem value="agresiva">Agresiva</ToggleGroupItem>
    </ToggleGroup>
  )

  if (q.isPending) return <LoadingCards count={6} className="sm:grid-cols-2" />
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  return (
    <div className={cn('space-y-8 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-heading text-lg font-semibold tracking-tight">{d.plan.plan_name}</h1>
            <p className="text-muted-foreground text-sm">
              {d.plan.market} · reglas tuyas, no una señal validada fuera de muestra.
            </p>
          </div>
          {header}
        </div>
        {mode === 'agresiva' && <p className="text-warn text-sm">⚠️ {d.aggressive_description}</p>}
        <Summary d={d} />
      </div>
      <AllocationSection rows={d.allocation} />
      <PositionsSection positions={d.positions} />
      <RebuySection rebuys={d.rebuys} />
      <ReinvestSection d={d} />
      <div className="space-y-2">
        <Details title="📋 Reglas de ejecución">
          <Rules items={d.plan.execution_rules} />
        </Details>
        <Details title="📋 Reglas generales de venta">
          <Rules items={d.general_rules} />
        </Details>
        <Details title="🔎 Antes de meter una acción nueva al plan">
          <Rules items={d.plan.new_stock_filter} />
        </Details>
      </div>
    </div>
  )
}

function Summary({ d }: { d: PlanData }) {
  const held = d.allocation.reduce((s, r) => s + (r.held_value_cop ?? 0), 0)
  const missing = d.allocation.reduce((s, r) => s + Math.max(r.gap_cop ?? 0, 0), 0)
  return (
    <div className="grid grid-cols-3 gap-3">
      <Stat label="Capital" value={millions(d.plan.capital_total)} />
      <Stat label="Ya tienes" value={millions(held)} />
      <Stat label="Falta" value={millions(missing)} />
    </div>
  )
}

function AllocationSection({ rows }: { rows: Allocation[] }) {
  return (
    <Section title="🛒 Compra" description="Cuánto le toca a cada acción y cuánto te falta (acciones enteras, comisión incluida).">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map((r) => {
          const progress = r.budget_cop ? Math.min(1, (r.held_value_cop ?? 0) / r.budget_cop) : 0
          const lowVolume = r.volume_shares != null && r.volume_shares < 100
          return (
            <Card key={r.ticker} size="sm">
              <CardContent className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold">{r.label}</div>
                    <div className="text-muted-foreground truncate text-xs">{r.name}</div>
                  </div>
                  <Badge variant="secondary">{pctPlain(r.weight)}</Badge>
                </div>
                <div className="bg-muted h-1.5 overflow-hidden rounded-full">
                  <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${progress * 100}%` }} />
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">
                    {money(r.held_value_cop)} de {millions(r.budget_cop)}
                  </span>
                  <span className="font-medium">
                    {r.sold_out ? '🔁 por niveles' : r.shares_missing ? `faltan ${num(r.shares_missing)} acc` : '✅ completo'}
                  </span>
                </div>
                <div className="text-muted-foreground flex justify-between text-xs">
                  <span>Hoy {money(r.price_cop)}</span>
                  <span className={cn(lowVolume && 'text-warn')} title="Volumen diario promedio, 20 ruedas">
                    {lowVolume && '⚠️ '}
                    {r.volume_shares == null ? '—' : `${num(r.volume_shares)} acc/día`}
                  </span>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        ⚠️ = menos de 100 acciones/día: una orden a mercado puede ejecutarse lejos del último precio, mejor orden límite.
      </p>
    </Section>
  )
}

function PositionsSection({ positions }: { positions: PlanPosition[] }) {
  const extra = positions.reduce(
    (s, p) => s + p.levels.filter((l) => l.kind === 'compra').reduce((a, l) => a + (l.cost_cop ?? 0), 0),
    0,
  )
  return (
    <Section
      title="💰 Cuándo vender y cuándo promediar"
      description="Sobre tu costo promedio (comisiones incluidas). ⚡ = el precio de hoy ya llegó a ese nivel."
    >
      {positions.length === 0 ? (
        <Empty>Todavía no tienes ninguna acción del plan.</Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {positions.map((p) => {
            const ups = p.levels.filter((l) => l.kind === 'venta')
            const downs = p.levels.filter((l) => l.kind === 'compra')
            const change = p.price_cop ? p.price_cop / p.avg_cost_cop - 1 : null
            return (
              <Card key={p.ticker} size="sm">
                <CardHeader>
                  <CardTitle className="flex items-baseline justify-between gap-2">
                    <span>
                      {p.label} <span className="text-muted-foreground text-xs font-normal">{p.shares} acc</span>
                    </span>
                    <span className="text-sm font-normal">
                      {money(p.price_cop)}{' '}
                      <span className={cn('text-xs', change == null ? '' : change >= 0 ? 'text-gain' : 'text-loss')}>
                        ({pct(change)})
                      </span>
                    </span>
                  </CardTitle>
                  <div className="text-muted-foreground text-xs">Tu costo {money(p.avg_cost_cop)}</div>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {ups.slice(0, -1).map((l, i) => (
                    <LevelRow
                      key={`u${i}`}
                      title={`${i + 1}ª venta · ${l.shares ? `vender ${l.shares} acc` : '0 acc (posición chica)'}`}
                      pct={multPct(l.mult)}
                      price={money(l.price_cop)}
                      reached={l.reached}
                      tone="gain"
                    />
                  ))}
                  {p.runner && (
                    <LevelRow
                      title={`Resto sin techo · ${p.runner.shares ?? 0} acc (${p.runner.pct}%)`}
                      pct={p.runner.active ? `−${pctPlain(p.runner.drop)} desde máx.` : `se activa ${multPct(p.runner.activation_mult)}`}
                      price={money(p.runner.active ? p.runner.stop_cop : p.runner.activation_cop)}
                      detail={
                        p.runner.active
                          ? `🟢 activo · máximo ${money(p.runner.high_cop)} · vender si baja a ${money(p.runner.stop_cop)}`
                          : `luego vender si cae ${pctPlain(p.runner.drop)} desde el máximo`
                      }
                      reached={p.runner.triggered}
                      tone="gain"
                    />
                  )}
                  {p.rebalance_above_percent != null && (
                    <LevelRow
                      title={`Rebalancear si pesa más de ${p.rebalance_above_percent}%`}
                      pct={`hoy ${pctPlain(p.weight_now)}`}
                      price=""
                      tone="neutral"
                    />
                  )}
                  {downs.map((l, i) => (
                    <LevelRow
                      key={`d${i}`}
                      title={`${i === 0 ? 'Si baja' : 'Si baja más'} · comprar ${l.shares ?? '—'} acc`}
                      pct={multPct(l.mult)}
                      price={money(l.price_cop)}
                      detail={l.new_avg_cop ? `promedio queda ${money(l.new_avg_cop)}` : undefined}
                      reached={l.reached}
                      tone="loss"
                    />
                  ))}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
      {extra > 0 && (
        <p className="text-muted-foreground text-xs">
          Sin ventas en pérdida: si baja, se compra más. Si todas tocaran todos sus niveles de compra harían falta{' '}
          <strong>{money(extra)}</strong> adicionales.
        </p>
      )}
    </Section>
  )
}

function RebuySection({ rebuys }: { rebuys: Rebuy[] }) {
  if (rebuys.length === 0) return null
  return (
    <Section
      title="🔁 Recompra"
      description="Las que vendiste completas se recompran por niveles sobre tu precio de salida neto, no al precio del día."
    >
      <div className="grid gap-3 lg:grid-cols-2">
        {rebuys.map((r) => {
          const vsRef = r.price_cop ? r.price_cop / r.reference_cop - 1 : null
          const n = r.levels.reduce((s, l) => s + l.shares, 0)
          const cost = r.levels.reduce((s, l) => s + l.cost_cop, 0)
          return (
            <Card key={r.ticker} size="sm">
              <CardHeader>
                <CardTitle className="flex items-baseline justify-between gap-2">
                  <span>{r.label}</span>
                  <span className="text-sm font-normal">
                    {money(r.price_cop)}{' '}
                    <span className={cn('text-xs', vsRef == null ? '' : vsRef < 0 ? 'text-gain' : 'text-loss')}>
                      ({pct(vsRef)})
                    </span>
                  </span>
                </CardTitle>
                <div className="text-muted-foreground text-xs">
                  Vendiste el {shortDate(r.exit_date)} · salida neta {money(r.reference_cop)}
                </div>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {r.levels.map((l, i) => (
                  <LevelRow
                    key={i}
                    title={`Nivel ${i + 1} · comprar ${l.shares} acc · ${money(l.cost_cop)}`}
                    pct={multPct(l.mult)}
                    price={money(l.price_cop)}
                    detail={l.distance != null ? `a ${pct(l.distance)} de hoy` : undefined}
                    reached={l.reached}
                    tone="loss"
                  />
                ))}
                <div className="text-muted-foreground pt-1 text-xs">
                  Total {n} acc · {money(cost)}
                  {n > 0 && ` · promedio ${money(cost / n)}`}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </Section>
  )
}

function ReinvestSection({ d }: { d: PlanData }) {
  const spent = d.reinvest.reduce((s, r) => s + r.buy_cost_cop, 0)
  return (
    <Section
      title="♻️ Efectivo por reinvertir"
      description={`Neto de ventas del plan desde el ${shortDate(d.plan.start_date)}, menos lo ya recomprado. Va primero a la más rezagada.`}
    >
      {d.cash_cop <= 0 ? (
        <Empty>Todavía no hay efectivo de ventas del plan.</Empty>
      ) : (
        <Card size="sm">
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-muted-foreground text-sm">Disponible</span>
              <span className="text-xl font-semibold">{money(d.cash_cop)}</span>
            </div>
            <div className="divide-y">
              {d.reinvest.map((r) => (
                <div key={r.ticker} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">{r.label}</span>{' '}
                    <span className="text-muted-foreground text-xs">
                      le falta {money(Math.max(r.gap_cop, 0))}
                    </span>
                  </div>
                  <div className="text-right text-xs">
                    {r.waiting ? (
                      <span className="text-muted-foreground">⏳ esperando nivel de recompra</span>
                    ) : r.buy_shares ? (
                      <span className="font-medium">
                        comprar {r.buy_shares} acc · {money(r.buy_cost_cop)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-muted-foreground text-xs">Sobrante sin asignar: {money(d.cash_cop - spent)}</div>
          </CardContent>
        </Card>
      )}
    </Section>
  )
}
