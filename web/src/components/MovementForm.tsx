import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { commissionFor, money } from '@/lib/format'
import { useAddMovement, useMeta, usePortfolio } from '@/lib/queries'
import { cn } from '@/lib/utils'

type Kind = 'compra' | 'venta'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const nowHHMM = () => new Date().toTimeString().slice(0, 5)

/** Acepta "45.960", "45960", "45.960,50" (formato colombiano) o "45960.5". */
const parseCop = (s: string) => {
  const t = s.trim().replace(/\s|\$/g, '')
  if (!t) return NaN
  const normalized = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  return Number(normalized)
}

export function MovementForm({ onDone }: { onDone: () => void }) {
  const meta = useMeta()
  const portfolio = usePortfolio()
  const add = useAddMovement()

  const [kind, setKind] = useState<Kind>('compra')
  const [ticker, setTicker] = useState('')
  const [shares, setShares] = useState('')
  const [price, setPrice] = useState('')
  const [commission, setCommission] = useState('')
  const [commissionTouched, setCommissionTouched] = useState(false)
  const [date, setDate] = useState(today())
  const [time, setTime] = useState(nowHHMM())

  const n = Number(shares)
  const p = parseCop(price)
  const gross = n > 0 && p > 0 ? n * p : 0
  const rate = meta.data?.commission

  // La comisión se calcula sola (Trii: 0,14875%, mínimo 7.437,50) hasta que la edites a mano.
  useEffect(() => {
    if (!commissionTouched && rate) setCommission(gross ? String(commissionFor(gross, rate.rate, rate.min_cop)) : '')
  }, [gross, rate, commissionTouched])

  const c = parseCop(commission)
  const total = gross ? (kind === 'compra' ? gross + (c || 0) : gross - (c || 0)) : 0

  const held = portfolio.data?.positions.find((x) => x.ticker === ticker)
  const ceiling = portfolio.data?.ceilings.find((x) => x.ticker === ticker)
  const effective = gross && n ? (gross + (c || 0)) / n : null

  const tickers = useMemo(() => {
    const all = meta.data?.tickers ?? []
    if (kind === 'compra') return all
    const owned = new Set(portfolio.data?.positions.map((x) => x.ticker))
    return all.filter((t) => owned.has(t.ticker))
  }, [meta.data, portfolio.data, kind])

  const errors: string[] = []
  if (!ticker) errors.push('Elige una acción.')
  if (!(n > 0 && Number.isInteger(n))) errors.push('Acciones: un número entero mayor a 0.')
  if (!(p > 0)) errors.push('Precio inválido.')
  if (!(c >= 0)) errors.push('Comisión inválida.')
  if (kind === 'venta' && held && n > held.shares) errors.push(`Solo tienes ${held.shares} acciones de ${held.label}.`)
  if (date > today()) errors.push('La fecha no puede ser futura.')

  const submit = () => {
    if (errors.length || add.isPending) return
    add.mutate(
      { kind, body: { ticker, shares: n, price_cop: p, commission_cop: c, date, time: time || null } },
      {
        onSuccess: () => {
          const label = meta.data?.tickers.find((t) => t.ticker === ticker)?.label ?? ticker
          toast.success(`${kind === 'compra' ? 'Compra' : 'Venta'} registrada: ${n} ${label} a ${money(p)}`)
          onDone()
        },
        onError: (e) => toast.error(e.message),
      },
    )
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <ToggleGroup
        value={[kind]}
        onValueChange={(v: string[]) => {
          if (!v[0]) return
          setKind(v[0] as Kind)
          setTicker('')
        }}
        variant="outline"
        className="w-full"
      >
        <ToggleGroupItem value="compra" className="flex-1">
          Compra
        </ToggleGroupItem>
        <ToggleGroupItem value="venta" className="flex-1">
          Venta
        </ToggleGroupItem>
      </ToggleGroup>

      <div className="space-y-1.5">
        <Label>Acción</Label>
        <Select
          value={ticker || null}
          onValueChange={(v) => setTicker((v as string) ?? '')}
          items={tickers.map((t) => ({ value: t.ticker, label: t.label }))}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Elige una acción" />
          </SelectTrigger>
          <SelectContent>
            {tickers.map((t) => (
              <SelectItem key={t.ticker} value={t.ticker}>
                {t.label} <span className="text-muted-foreground text-xs">{t.ticker}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {held && (
          <p className="text-muted-foreground text-xs">
            Tienes {held.shares} acc · costo promedio {money(held.avg_price_cop)}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="shares">Acciones</Label>
          <Input id="shares" inputMode="numeric" value={shares} onChange={(e) => setShares(e.target.value.replace(/\D/g, ''))} placeholder="0" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="price">Precio (COP)</Label>
          <Input id="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="45.960" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="date">Fecha</Label>
          <Input id="date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="time">Hora</Label>
          <Input id="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="commission">Comisión (COP, con IVA)</Label>
        <Input
          id="commission"
          inputMode="decimal"
          value={commission}
          onChange={(e) => {
            setCommissionTouched(true)
            setCommission(e.target.value)
          }}
        />
        <p className="text-muted-foreground text-xs">
          {commissionTouched ? 'Editada a mano.' : 'Calculada: 0,14875% con mínimo de $7.437,50.'} Revísala contra el
          comprobante de Trii.
        </p>
      </div>

      {gross > 0 && (
        <div className="bg-muted/60 space-y-1 rounded-lg p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Valor de las acciones</span>
            <span>{money(gross)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>{kind === 'compra' ? 'Total a pagar' : 'Total a recibir'}</span>
            <span>{money(total)}</span>
          </div>
          {kind === 'compra' && ceiling && effective && (
            <div className={cn('pt-1 text-xs', effective < ceiling.ceiling_cop ? 'text-gain' : 'text-loss')}>
              {effective < ceiling.ceiling_cop ? '🟢 Por debajo' : '⚠️ Por encima'} de tu tope de compra{' '}
              {money(ceiling.ceiling_cop)} (5% bajo {ceiling.basis === 'costo promedio' ? 'tu costo promedio' : 'tu salida neta'} de{' '}
              {money(ceiling.reference_cop)}).
              Con comisión pagas {money(effective)} por acción.
            </div>
          )}
          {kind === 'venta' && held && n > 0 && n <= held.shares && (
            <div className="text-muted-foreground pt-1 text-xs">
              Costo de esas acciones {money(held.avg_price_cop * n)} · ganancia aprox.{' '}
              <span className={total - held.avg_price_cop * n >= 0 ? 'text-gain' : 'text-loss'}>
                {money(total - held.avg_price_cop * n)}
              </span>
            </div>
          )}
        </div>
      )}

      {errors.length > 0 && (shares || price) && <p className="text-loss text-xs">{errors[0]}</p>}

      <Button type="submit" className="w-full" size="lg" disabled={errors.length > 0 || add.isPending}>
        {add.isPending && <Loader2 className="animate-spin" />}
        {add.isPending ? 'Guardando y sincronizando…' : `Registrar ${kind}`}
      </Button>
    </form>
  )
}
