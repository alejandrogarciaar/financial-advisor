import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type MovementIn } from './api'

// Concurrencia del lado del cliente (TanStack Query): un solo pedido en vuelo por clave aunque
// varios componentes lo pidan a la vez, datos viejos visibles mientras llegan los nuevos (sin
// pantallazos en blanco), refresco en segundo plano cada minuto y al volver a la pestaña, y
// reintentos con backoff si la red falla.

const MINUTE = 60_000

export const usePortfolio = () =>
  useQuery({ queryKey: ['portfolio'], queryFn: api.portfolio, refetchInterval: MINUTE, staleTime: 30_000 })

export const usePlan = (mode: 'base' | 'agresiva') =>
  useQuery({
    queryKey: ['plan', mode],
    queryFn: () => api.plan(mode),
    refetchInterval: MINUTE,
    staleTime: 30_000,
    placeholderData: (prev) => prev, // al cambiar Base/Agresiva no se vacía la pantalla
  })

// Metas de analistas: cambian poco, el API las cachea 6 h.
export const useProjection = () =>
  useQuery({ queryKey: ['projection'], queryFn: api.projection, staleTime: 10 * MINUTE })

export const useMovements = () => useQuery({ queryKey: ['movements'], queryFn: api.movements })

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity })

export const useAddMovement = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, body }: { kind: 'compra' | 'venta'; body: MovementIn }) => api.addMovement(kind, body),
    // Una compra/venta cambia todo: posiciones, topes, plan y la lista de movimientos.
    onSuccess: () => qc.invalidateQueries(),
  })
}
