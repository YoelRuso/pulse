// Estado del descubrimiento en el front, como reducer puro para probarlo sin React ni red.
// Mientras se vuelve a descubrir se conserva la última topología: el lienzo no parpadea.
import type { Topology } from '@pulse/shared';
import type { TopologyResult } from './topologyClient.js';

export interface TopologyState {
  /** La última topología que llegó bien. */
  topology: Topology | null;
  /** Hay una petición en curso. */
  loading: boolean;
  /** El último intento falló, y por qué. Entonces no hay topología que pintar. */
  error: { kind: 'unreachable' | 'failed'; message: string } | null;
}

export type TopologyAction = { type: 'start' } | { type: 'done'; result: TopologyResult };

export const INITIAL_TOPOLOGY: TopologyState = { topology: null, loading: true, error: null };

export function topologyReducer(state: TopologyState, action: TopologyAction): TopologyState {
  switch (action.type) {
    case 'start':
      return { ...state, loading: true };
    case 'done': {
      const { result } = action;
      if (result.kind === 'ok') return { topology: result.topology, loading: false, error: null };
      // Si LocalStack se cae, lo que se pintaba ya no es cierto: se deja de mostrar.
      return { topology: null, loading: false, error: result };
    }
  }
}
