import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Empty, ErrorState, LoadingCards } from '@/components/common'
import { money, shortDate } from '@/lib/format'
import { useMovements } from '@/lib/queries'
import { cn } from '@/lib/utils'

type Filter = 'todas' | 'compra' | 'venta'

export function Movimientos() {
  const q = useMovements()
  const [filter, setFilter] = useState<Filter>('todas')
  const items = useMemo(
    () => (q.data?.items ?? []).filter((m) => filter === 'todas' || m.kind === filter),
    [q.data, filter],
  )

  if (q.isPending) return <LoadingCards count={8} />
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />

  // Agrupadas por día, más reciente primero.
  const groups: [string, typeof items][] = []
  for (const m of items) {
    const last = groups[groups.length - 1]
    if (last && last[0] === m.date) last[1].push(m)
    else groups.push([m.date, [m]])
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-heading text-lg font-semibold tracking-tight">Movimientos</h1>
        <ToggleGroup
          value={[filter]}
          onValueChange={(v: string[]) => v[0] && setFilter(v[0] as Filter)}
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="todas">Todas</ToggleGroupItem>
          <ToggleGroupItem value="compra">Compras</ToggleGroupItem>
          <ToggleGroupItem value="venta">Ventas</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <p className="text-muted-foreground text-sm">Solo se agregan: nada se edita ni se borra desde acá.</p>
      {groups.length === 0 && <Empty>Sin movimientos.</Empty>}
      {groups.map(([day, list]) => (
        <div key={day} className="space-y-2">
          <div className="text-muted-foreground text-xs font-medium">{shortDate(day)}</div>
          <Card size="sm">
            <CardContent className="divide-y">
              {list.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={m.kind === 'compra' ? 'secondary' : 'outline'}>
                        {m.kind === 'compra' ? 'Compra' : 'Venta'}
                      </Badge>
                      <span className="font-medium">{m.label}</span>
                    </div>
                    <div className="text-muted-foreground mt-0.5 text-xs">
                      {m.shares} acc × {money(m.price_cop)}
                      {m.time && ` · ${m.time}`} · comisión {money(m.commission_cop)}
                    </div>
                  </div>
                  <div className={cn('shrink-0 text-right text-sm font-semibold', m.kind === 'venta' && 'text-gain')}>
                    {m.kind === 'venta' ? '+' : '−'}
                    {money(m.total_cop)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ))}
    </div>
  )
}
