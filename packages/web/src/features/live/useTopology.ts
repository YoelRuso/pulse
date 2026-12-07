// Descubre la topología al montar y cuando se pide de nuevo. Una petición nueva cancela la
// anterior, así una respuesta lenta nunca pisa a una más reciente.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { fetchTopology } from './topologyClient.js';
import { INITIAL_TOPOLOGY, topologyReducer } from './topologyState.js';

export function useTopology() {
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
    refresh();
    return () => current.current?.abort();
  }, [refresh]);

  return { ...state, refresh };
}
