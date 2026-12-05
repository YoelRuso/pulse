// Almacén de lo que pasa en el lienzo. Cualquier fuente de eventos (hoy el reproductor de
// escenarios; en el futuro la conexión en vivo) escribe aquí la traza, y el lienzo solo la lee.
// Cada nodo y cada conexión se suscriben a su propio trozo, así un salto no re-renderiza todo.
import type { Hop } from '@pulse/shared';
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
  setTrace: (trace: {
    completed: readonly Hop[];
    inFlight: Hop | null;
    hopDurationMs: number;
  }) => void;
  clear: () => void;
  selectNode: (id: string | null) => void;
}

const sameStats = (a: NodeStats, b: NodeStats) =>
  a.received === b.received && a.sent === b.sent && a.errors === b.errors && a.queued === b.queued;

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
      stats: keepUnchanged(prev.stats, deriveStats(completed)),
      activity: deriveActivity(completed, inFlight),
      edgeStates: deriveEdgeStates(completed, inFlight),
    });
  },
  clear: () => set({ completed: [], inFlight: null, stats: {}, activity: {}, edgeStates: {} }),
  selectNode: (id) => set({ selectedNodeId: id }),
}));

export const useNodeStats = (id: string) => useFlowStore((s) => s.stats[id] ?? EMPTY_STATS);
export const useNodeActivity = (id: string) => useFlowStore((s) => s.activity[id] ?? 'idle');
export const useEdgeState = (id: string) => useFlowStore((s) => s.edgeStates[id] ?? 'idle');
