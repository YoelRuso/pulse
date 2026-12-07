// Almacén de lo que pasa en el lienzo. Cualquier fuente de eventos (hoy el reproductor de
// escenarios; en el futuro la conexión en vivo) escribe aquí la traza, y el lienzo solo la lee.
// Cada nodo y cada conexión se suscriben a su propio trozo, así un salto no re-renderiza todo.
import type { Hop, QueueStats } from '@pulse/shared';
import { create } from 'zustand';
import {
  EMPTY_STATS,
  deriveActivity,
  deriveEdgeStates,
  deriveStats,
  type EdgeState,
  type NodeActivity,
  type NodeStats,
} from './trace.js';

export interface TracePath {
  nodes: ReadonlySet<string>;
  /** Claves `edgeKey(origen, destino)`. */
  edges: ReadonlySet<string>;
}

export interface FlowState {
  completed: readonly Hop[];
  inFlight: Hop | null;
  /** Cambia con cada salto nuevo: sirve de `key` para reiniciar la animación del mensaje. */
  inFlightSeq: number;
  /** Lo que tarda el salto en curso en llegar, para la animación. */
  hopDurationMs: number;
  stats: Record<string, NodeStats>;
  activity: Record<string, NodeActivity>;
  edgeStates: Record<string, EdgeState>;
  selectedNodeId: string | null;
  /**
   * Los recursos y conexiones del recorrido elegido, si la fuente lo sabe de antemano (la
   * simulación sí; en vivo no). Mientras hay traza, lo que queda fuera se atenúa.
   */
  path: TracePath | null;
  setPath: (path: TracePath | null) => void;
  /**
   * De dónde salen los contadores: de la traza de saltos (simulación) o de lo que dice LocalStack
   * (en vivo, solo colas). El detalle enseña unos datos u otros según esto.
   */
  statsSource: 'trace' | 'live';
  /** Contadores leídos de LocalStack. No hay traza: se borra la que hubiera. */
  setLiveStats: (queues: Record<string, QueueStats>) => void;
  setTrace: (trace: {
    completed: readonly Hop[];
    inFlight: Hop | null;
    hopDurationMs: number;
  }) => void;
  clear: () => void;
  selectNode: (id: string | null) => void;
}

const sameStats = (a: NodeStats, b: NodeStats) =>
  a.received === b.received &&
  a.sent === b.sent &&
  a.errors === b.errors &&
  a.queued === b.queued &&
  a.inFlight === b.inFlight &&
  a.delayed === b.delayed;

/** Los contadores de cola de LocalStack como contadores de nodo. */
export function liveStats(queues: Record<string, QueueStats>): Record<string, NodeStats> {
  const out: Record<string, NodeStats> = {};
  for (const [id, q] of Object.entries(queues)) {
    out[id] = { ...EMPTY_STATS, queued: q.visible, inFlight: q.inFlight, delayed: q.delayed };
  }
  return out;
}

/** Conserva el objeto anterior de cada nodo si no cambia, para que su selector no dispare. */
function keepUnchanged(
  prev: Record<string, NodeStats>,
  next: Record<string, NodeStats>,
): Record<string, NodeStats> {
  const out: Record<string, NodeStats> = {};
  for (const [id, s] of Object.entries(next)) {
    const old = prev[id];
    out[id] = old && sameStats(old, s) ? old : s;
  }
  return out;
}

export const useFlowStore = create<FlowState>()((set, get) => ({
  completed: [],
  inFlight: null,
  inFlightSeq: 0,
  hopDurationMs: 0,
  stats: {},
  activity: {},
  edgeStates: {},
  selectedNodeId: null,
  statsSource: 'trace',
  setLiveStats: (queues) =>
    set((prev) => ({
      completed: [],
      inFlight: null,
      activity: {},
      edgeStates: {},
      stats: keepUnchanged(prev.stats, liveStats(queues)),
      statsSource: 'live',
    })),
  path: null,
  setPath: (path) => set({ path }),
  setTrace: ({ completed, inFlight, hopDurationMs }) => {
    const prev = get();
    // Un salto nuevo, o el mismo con otra duración (cambio de velocidad): la animación se
    // reinicia a la vez que el temporizador del reproductor.
    const newHop =
      inFlight !== null && (inFlight !== prev.inFlight || hopDurationMs !== prev.hopDurationMs);
    set({
      completed,
      inFlight,
      hopDurationMs,
      inFlightSeq: newHop ? prev.inFlightSeq + 1 : prev.inFlightSeq,
      statsSource: 'trace',
      stats: keepUnchanged(prev.stats, deriveStats(completed)),
      activity: deriveActivity(completed, inFlight),
      edgeStates: deriveEdgeStates(completed, inFlight),
    });
  },
  clear: () =>
    set({
      completed: [],
      inFlight: null,
      stats: {},
      activity: {},
      edgeStates: {},
      statsSource: 'trace',
    }),
  selectNode: (id) => set({ selectedNodeId: id }),
}));

export const useNodeStats = (id: string) => useFlowStore((s) => s.stats[id] ?? EMPTY_STATS);
export const useNodeActivity = (id: string) => useFlowStore((s) => s.activity[id] ?? 'idle');
export const useEdgeState = (id: string) => useFlowStore((s) => s.edgeStates[id] ?? 'idle');

/** Hay un recorrido elegido y en marcha (o ya hecho): lo que no participa se atenúa. */
type DimInput = Pick<FlowState, 'path' | 'completed' | 'inFlight'>;
const dimming = (s: DimInput) => s.path !== null && (s.completed.length > 0 || s.inFlight !== null);

export const nodeDimmed = (s: DimInput, id: string) => dimming(s) && !s.path?.nodes.has(id);
export const edgeDimmed = (s: DimInput, key: string) => dimming(s) && !s.path?.edges.has(key);

export const useNodeDimmed = (id: string) => useFlowStore((s) => nodeDimmed(s, id));
export const useEdgeDimmed = (key: string) => useFlowStore((s) => edgeDimmed(s, key));
