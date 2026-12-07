// Descubre la topología cuando la conexión está lista, cada vez que cambia y cuando se pide de
// nuevo. Una petición nueva cancela la anterior, así una respuesta lenta (de un LocalStack que ya
// no es el elegido) nunca pisa a una más reciente.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchTopology, type TopologyResult } from './topologyClient.js';
import { INITIAL_TOPOLOGY, topologyReducer } from './topologyState.js';

/**
 * @param connectionKey identifica la conexión activa; `null` mientras se sincroniza con el
 *   backend, para no descubrir contra un LocalStack que está a punto de cambiar.
 */
export function useTopology(connectionKey: string | null) {
  const [state, dispatch] = useReducer(topologyReducer, INITIAL_TOPOLOGY);
  const current = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    dispatch({ type: 'start' });
    fetchTopology(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) dispatch({ type: 'done', result });
      },
      () => {
        // Solo llega aquí una petición cancelada, que ya no le importa a nadie.
      },
    );
  }, []);

  useEffect(() => {
    if (connectionKey === null) return;
    refresh();
    return () => current.current?.abort();
  }, [refresh, connectionKey]);

  /** Una topología o un fallo que llega por el canal en vivo, sin haberla pedido. */
  const receive = useCallback((result: TopologyResult) => {
    // Lo que llega por el canal es más reciente que una petición que aún no ha vuelto.
    current.current?.abort();
    dispatch({ type: 'done', result });
  }, []);

  return { ...state, refresh, receive };
}
