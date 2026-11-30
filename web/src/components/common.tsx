import type { ReactNode } from 'react'
import { AlertTriangle, ChevronDown, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-base font-semibold tracking-tight">{title}</h2>
          {description && <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Stat({
  label,
  value,
  sub,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  className?: string
}) {
  return (
    <Card size="sm" className={className}>
      <CardContent>
        <div className="text-muted-foreground text-xs font-medium">{label}</div>
        <div className="mt-1 text-lg font-semibold tracking-tight sm:text-xl">{value}</div>
        {sub && <div className="mt-0.5 text-xs">{sub}</div>}
      </CardContent>
    </Card>
  )
}

export function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group bg-card ring-foreground/10 rounded-xl ring-1">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium select-none">
        {title}
        <ChevronDown className="text-muted-foreground size-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="text-muted-foreground space-y-1.5 px-4 pb-4 text-sm">{children}</div>
    </details>
  )
}

export function Rules({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-4">
      {items.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  )
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
        <AlertTriangle className="text-warn size-6" />
        <div>
          <div className="font-medium">No pudimos cargar los datos</div>
          <div className="text-muted-foreground text-sm">{error.message}</div>
        </div>
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw /> Reintentar
        </Button>
      </CardContent>
    </Card>
  )
}

export function LoadingCards({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid gap-3', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-24 rounded-xl" />
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="text-muted-foreground rounded-xl border border-dashed px-4 py-6 text-center text-sm">
      {children}
    </div>
  )
}

/** Celda de un nivel (venta / compra / recompra): % · precio · acción, con ⚡ si ya llegó. */
export function LevelRow({
  title,
  pct,
  price,
  detail,
  reached,
  tone,
}: {
  title: string
  pct: string
  price: string
  detail?: ReactNode
  reached?: boolean | null
  tone: 'gain' | 'loss' | 'neutral'
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm',
        reached ? 'bg-warn/15 ring-warn/40 ring-1' : 'bg-muted/50',
      )}
    >
      <div className="min-w-0">
        <div className="text-muted-foreground text-xs">
          {reached && '⚡ '}
          {title}
        </div>
        {detail && <div className="mt-0.5 text-xs">{detail}</div>}
      </div>
      <div className="shrink-0 text-right">
        <div
          className={cn(
            'text-xs font-semibold',
            tone === 'gain' && 'text-gain',
            tone === 'loss' && 'text-loss',
          )}
        >
          {pct}
        </div>
        <div className="font-medium">{price}</div>
      </div>
    </div>
  )
}
