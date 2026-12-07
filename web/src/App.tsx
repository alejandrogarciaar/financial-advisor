import { useEffect, useState, type ComponentType } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Map, Moon, Plus, RefreshCw, Sun, TrendingUp, Wallet } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { MovementForm } from '@/components/MovementForm'
import { timeAgo } from '@/lib/format'
import { usePortfolio } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { Cartera } from '@/views/Cartera'
import { Movimientos } from '@/views/Movimientos'
import { Plan } from '@/views/Plan'
import { Proyeccion } from '@/views/Proyeccion'

type View = 'cartera' | 'plan' | 'proyeccion' | 'movimientos'

const NAV: { id: View; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'cartera', label: 'Cartera', icon: Wallet },
  { id: 'plan', label: 'Plan', icon: Map },
  { id: 'proyeccion', label: 'Proyección', icon: TrendingUp },
  { id: 'movimientos', label: 'Movimientos', icon: ArrowLeftRight },
]

const readHash = (): View => {
  const h = window.location.hash.slice(1)
  return NAV.some((n) => n.id === h) ? (h as View) : 'cartera'
}

function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

export default function App() {
  // La pestaña vive en el hash (#plan): el botón atrás del celular funciona y un recargo no te saca.
  const [view, setView] = useState<View>(readHash)
  const [formOpen, setFormOpen] = useState(false)
  const desktop = useMediaQuery('(min-width: 768px)')

  useEffect(() => {
    const on = () => setView(readHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const go = (v: View) => {
    if (v !== view) window.location.hash = v
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="bg-background text-foreground min-h-dvh md:flex">
      {/* Barra lateral (escritorio) */}
      <aside className="bg-sidebar sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-1 border-r p-3 md:flex">
        <div className="px-2 py-3 font-semibold tracking-tight">💰 Portafolio</div>
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => go(n.id)}
            className={cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
              view === n.id
                ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                : 'text-muted-foreground hover:bg-sidebar-accent/60',
            )}
          >
            <n.icon className="size-4" />
            {n.label}
          </button>
        ))}
        <Button className="mt-3" onClick={() => setFormOpen(true)}>
          <Plus /> Registrar
        </Button>
        <div className="mt-auto">
          <ThemeToggle />
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <TopBar showTheme={!desktop} />
        <main className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 md:px-8 md:pt-6 md:pb-12">
          <div key={view} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-200">
            {view === 'cartera' && <Cartera />}
            {view === 'plan' && <Plan />}
            {view === 'proyeccion' && <Proyeccion />}
            {view === 'movimientos' && <Movimientos />}
          </div>
        </main>
      </div>

      {/* Navegación inferior (celular) */}
      <nav className="bg-background/90 fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-4">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => go(n.id)}
              className={cn(
                'flex flex-col items-center gap-0.5 py-2.5 text-[11px] transition-colors',
                view === n.id ? 'text-foreground font-medium' : 'text-muted-foreground',
              )}
            >
              <n.icon className="size-5" />
              {n.label}
            </button>
          ))}
        </div>
      </nav>
      <Button
        className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 size-14 rounded-full shadow-lg md:hidden"
        onClick={() => setFormOpen(true)}
        aria-label="Registrar compra o venta"
      >
        <Plus className="size-6" />
      </Button>

      <Sheet open={formOpen} onOpenChange={setFormOpen}>
        <SheetContent
          side={desktop ? 'right' : 'bottom'}
          className={cn('overflow-y-auto', desktop ? 'sm:max-w-md' : 'max-h-[92dvh] rounded-t-2xl')}
        >
          <SheetHeader>
            <SheetTitle>Registrar movimiento</SheetTitle>
            <SheetDescription>Copia los datos del comprobante de Trii.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            <MovementForm onDone={() => setFormOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function TopBar({ showTheme }: { showTheme: boolean }) {
  const portfolio = usePortfolio()
  const fetching = useIsFetching()
  const qc = useQueryClient()
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 30_000)
    return () => clearInterval(id)
  }, [])

  return (
    <header className="bg-background/85 sticky top-0 z-30 flex items-center justify-between gap-2 border-b px-4 py-2.5 backdrop-blur md:px-8">
      <div className="font-semibold tracking-tight md:hidden">💰 Portafolio</div>
      <div className="text-muted-foreground ml-auto flex items-center gap-1 text-xs">
        {portfolio.data && <span>Precios {timeAgo(portfolio.data.as_of)}</span>}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Actualizar"
          onClick={() => qc.invalidateQueries()}
          disabled={fetching > 0}
        >
          <RefreshCw className={cn(fetching > 0 && 'animate-spin')} />
        </Button>
        {showTheme && <ThemeToggle compact />}
      </div>
    </header>
  )
}

function ThemeToggle({ compact }: { compact?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  return (
    <Button
      variant="ghost"
      size={compact ? 'icon-sm' : 'sm'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      aria-label="Cambiar tema"
      className={cn(!compact && 'w-full justify-start')}
    >
      {dark ? <Sun /> : <Moon />}
      {!compact && (dark ? 'Tema claro' : 'Tema oscuro')}
    </Button>
  )
}
