import { useState, type ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Details, Empty, ErrorState, LoadingCards, Rules, Section, Stat } from '@/components/common'
import type { ProjectionData, ProjectionPosition } from '@/lib/api'
import { money, millions, num, pct } from '@/lib/format'
import { useProjection } from '@/lib/queries'
import { cn } from '@/lib/utils'

// Simulador "¿cuánto puede valer la cartera en N años?". Los analistas solo publican metas a 12
// meses, así que el año 1 usa esa meta (media, baja o alta del consenso) y los años siguientes un
// crecimiento anual que elige el usuario. Bitcoin no tiene consenso: se pide el precio objetivo.

type Target = 'low' | 'mean' | 'high'
type Assumptions = { years: number; target: Target; growth: number; btc: number; fx: number }
type Preset = 'conservador' | 'base' | 'optimista'

const presetValues = (preset: Preset, btcNow: number): Omit<Assumptions, 'years'> => {
  switch (preset) {
    case 'conservador':
      return { target: 'mean', growth: 0, btc: Math.round(btcNow), fx: 0 }
    case 'base':
      return { target: 'mean', growth: 0.08, btc: 150_000, fx: 0 }
    case 'optimista':
      return { target: 'mean', growth: 0.15, btc: 500_000, fx: 0 }
  }
}

const upsideFor = (p: ProjectionPosition, t: Target) =>
  t === 'low' ? p.upside_low : t === 'high' ? p.upside_high : p.upside_mean

/** Múltiplo sobre el valor de hoy (en pesos) de una posición al cabo de `a.years`. */
function factor(p: ProjectionPosition, a: Assumptions, btcNow: number | null): number {
  const fx = 1 + a.fx
  if (p.kind === 'btc') return btcNow ? (a.btc / btcNow) * fx : fx
  const up = upsideFor(p, a.target)
  if (up == null) return (1 + a.growth) ** a.years * fx
  return (1 + up) * (1 + a.growth) ** (a.years - 1) * fx
}

export function Proyeccion() {
  const q = useProjection()
  if (q.isPending) return <LoadingCards count={4} className="sm:grid-cols-2" />
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return <Simulator d={q.data} />
}

function Simulator({ d }: { d: ProjectionData }) {
  const btcNow = d.btc_usd ?? 0
  const [preset, setPreset] = useState<Preset | null>('base')
  const [a, setA] = useState<Assumptions>({ years: 5, ...presetValues('base', btcNow) })
  const set = (patch: Partial<Assumptions>) => {
    setA((prev) => ({ ...prev, ...patch }))
    if (!('years' in patch && Object.keys(patch).length === 1)) setPreset(null)
  }
  const applyPreset = (p: Preset) => {
    setPreset(p)
    setA((prev) => ({ ...prev, ...presetValues(p, btcNow) }))
  }

  const rows = d.positions
    .filter((p) => p.value_cop != null)
    .map((p) => ({ p, f: factor(p, a, d.btc_usd) }))
    .map((r) => ({ ...r, future: (r.p.value_cop ?? 0) * r.f }))
  const today = rows.reduce((s, r) => s + (r.p.value_cop ?? 0), 0)
  const invested = rows.reduce((s, r) => s + r.p.invested_cop, 0)
  const future = rows.reduce((s, r) => s + r.future, 0)
  const multiple = today ? future / today : null
  const cagr = multiple && a.years ? multiple ** (1 / a.years) - 1 : null
  const btcShare = today ? rows.filter((r) => r.p.kind === 'btc').reduce((s, r) => s + (r.p.value_cop ?? 0), 0) / today : 0

  if (rows.length === 0) return <Empty>Sin posiciones abiertas.</Empty>

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Card className="overflow-hidden">
          <CardContent className="space-y-1">
            <div className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Valor estimado en {a.years} {a.years === 1 ? 'año' : 'años'}
            </div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{money(future)}</div>
            <div className="text-muted-foreground text-sm">
              <span className={cn('font-medium', multiple != null && multiple >= 1 ? 'text-gain' : 'text-loss')}>
                {multiple != null ? `${multiple.toFixed(1).replace('.', ',')}x` : '—'}
              </span>{' '}
              lo de hoy · {pct(cagr)} anual
            </div>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Vale hoy" value={millions(today)} />
          <Stat
            label="Invertido"
            value={millions(invested)}
            sub={<span className="text-muted-foreground">{pct(invested ? future / invested - 1 : null)} al final</span>}
          />
        </div>
      </div>

      <Section title="Supuestos" description="Elige un escenario o ajusta cada supuesto.">
        <Card size="sm">
          <CardContent className="space-y-5">
            <ToggleGroup
              value={preset ? [preset] : []}
              onValueChange={(v: string[]) => v[0] && applyPreset(v[0] as Preset)}
              variant="outline"
              size="sm"
            >
              <ToggleGroupItem value="conservador">Conservador</ToggleGroupItem>
              <ToggleGroupItem value="base">Base</ToggleGroupItem>
              <ToggleGroupItem value="optimista">Optimista</ToggleGroupItem>
            </ToggleGroup>

            <Slider
              label="Plazo"
              value={a.years}
              display={`${a.years} ${a.years === 1 ? 'año' : 'años'}`}
              min={1}
              max={10}
              step={1}
              onChange={(years) => set({ years })}
            />

            <Field label="Año 1: meta de los analistas a 12 meses">
              <ToggleGroup
                value={[a.target]}
                onValueChange={(v: string[]) => v[0] && set({ target: v[0] as Target })}
                variant="outline"
                size="sm"
              >
                <ToggleGroupItem value="low">Más baja</ToggleGroupItem>
                <ToggleGroupItem value="mean">Promedio</ToggleGroupItem>
                <ToggleGroupItem value="high">Más alta</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Slider
              label={a.years > 1 ? `Crecimiento anual desde el año 2` : 'Crecimiento anual (fondos sin meta)'}
              value={Math.round(a.growth * 100)}
              display={pct(a.growth)}
              min={-10}
              max={30}
              step={1}
              onChange={(v) => set({ growth: v / 100 })}
            />

            <Field
              label={`Precio de Bitcoin al final del plazo (USD)`}
              hint={`Hoy ${money(btcNow)} · ${pct(btcShare)} de tu cartera`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1000}
                  value={a.btc}
                  onChange={(e) => set({ btc: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-36 tabular-nums"
                />
                {[50_000, 150_000, 500_000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => set({ btc: v })}
                    className={cn(
                      'rounded-md border px-2 py-1 text-xs',
                      a.btc === v ? 'bg-accent font-medium' : 'text-muted-foreground',
                    )}
                  >
                    {v / 1000} mil
                  </button>
                ))}
              </div>
            </Field>

            <Slider
              label="Dólar frente al peso en todo el plazo"
              value={Math.round(a.fx * 100)}
              display={a.fx === 0 ? 'igual' : pct(a.fx)}
              min={-30}
              max={30}
              step={5}
              onChange={(v) => set({ fx: v / 100 })}
            />
          </CardContent>
        </Card>
      </Section>

      <Section title="Por acción" description="Valor hoy → valor estimado al final del plazo.">
        <Card size="sm">
          <CardContent className="divide-y">
            {rows.map(({ p, f, future: fut }) => {
              const up = p.kind === 'stock' ? upsideFor(p, a.target) : null
              return (
                <div key={p.ticker} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="font-medium">{p.label}</div>
                    <div className="text-muted-foreground text-xs">
                      {p.kind === 'btc'
                        ? `Bitcoin a ${money(a.btc)}`
                        : up != null
                          ? `Año 1 ${pct(up)} · ${num(p.analysts)} analistas`
                          : 'Sin meta de analistas'}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold">{millions(fut)}</div>
                    <div className="text-muted-foreground text-xs">
                      {millions(p.value_cop)} ·{' '}
                      <span className={f >= 1 ? 'text-gain' : 'text-loss'}>{f.toFixed(1).replace('.', ',')}x</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      </Section>

      <Details title="ℹ️ Cómo se calcula">
        <Rules
          items={[
            'Los analistas solo publican metas a 12 meses. El año 1 usa esa meta (consenso de Yahoo Finance) y desde el año 2 crece al ritmo que elijas.',
            'Bitcoin no tiene consenso de analistas: IBIT se mueve igual que el precio de Bitcoin que pongas.',
            'Tus acciones cotizan en pesos, así que siguen al dólar: si el dólar sube, el valor en pesos sube.',
            'Las metas de los analistas suelen ser optimistas. No incluye comisiones, dividendos ni impuestos. Es una estimación, no una recomendación.',
          ]}
        />
      </Details>
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="text-muted-foreground text-xs">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

function Slider({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  display: string
  min: number
  max: number
  step: number
  onChange: (v: number) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-primary w-full"
      />
    </label>
  )
}
