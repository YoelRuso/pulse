// Almacén de lo que pasa en el lienzo. Cualquier fuente de eventos (el reproductor de escenarios
// o el recorrido en vivo) escribe aquí la traza, y el lienzo solo la lee.
// Cada nodo y cada conexión se suscriben a su propio trozo, así un salto no re-renderiza todo.
import type { Graph, Hop, QueueStats, ServiceHealth } from '@pulse/shared';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import {
  EMPTY_STATS,
  deriveActivity,
  deriveEdgeStates,
  deriveStats,
  edgeKey,
  withEvents,
  type EdgeState,
  type NodeActivity,
  type NodeStats,
} from './trace.js';

export interface TracePath {
  nodes: ReadonlySet<string>;
  /** Claves `edgeKey(origen, destino)`. */
  edges: ReadonlySet<string>;
}

export interface TraceInput {
  completed: readonly Hop[];
  inFlight: Hop | null;
  hopDurationMs: number;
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
   * Vecindario directo (conexiones entrantes y salientes) del recurso bajo el ratón o elegido
   * cuando no hay una traza en marcha: ilumina sus cables y atenúa el resto.
   */
  focus: TracePath | null;
  setFocus: (focus: TracePath | null) => void;
  /**
   * De dónde salen los contadores: de la traza de saltos (simulación) o de lo que dice LocalStack
   * (en vivo, solo colas). El detalle enseña unos datos u otros según esto.
   */
  statsSource: 'trace' | 'live';
  /**
   * Contadores leídos de LocalStack. Una traza de la simulación que quedara se borra; la del
   * recorrido en vivo convive con ellos.
   */
  setLiveStats: (queues: Record<string, QueueStats>) => void;
  /** Salud de los servicios propios de `pulse.config.json`, por id de nodo (ADR 0013). */
  services: Record<string, ServiceHealth>;
  setServices: (services: Record<string, ServiceHealth>) => void;
  /** Traza de la simulación: los contadores salen de los saltos. */
  setTrace: (trace: TraceInput) => void;
  /**
   * Traza del recorrido en vivo (ADR 0010): anima los saltos sin tocar los contadores, que en
   * vivo vienen de LocalStack.
   */
  setLiveTrace: (trace: TraceInput) => void;
  /**
   * Los nombres de los eventos que se han visto pasar por cada conexión (`edgeKey`), en el orden en
   * que aparecieron. No depende de lo que se esté reproduciendo.
   */
  seenEvents: Readonly<Record<string, readonly string[]>>;
  noteEvents: (hops: readonly Pick<Hop, 'from' | 'to' | 'event'>[]) => void;
  /** Al mirar otro LocalStack, lo visto en el anterior no vale. */
  forgetEvents: () => void;
  clear: () => void;
  selectNode: (id: string | null) => void;
}

/** Lo que cambia con una traza nueva, salvo los contadores. */
function traceChange(prev: FlowState, { completed, inFlight, hopDurationMs }: TraceInput) {
  // Un salto nuevo, o el mismo con otra duración (cambio de velocidad): la animación se
  // reinicia a la vez que el temporizador del reproductor.
  const newHop =
    inFlight !== null && (inFlight !== prev.inFlight || hopDurationMs !== prev.hopDurationMs);
  return {
    completed,
    inFlight,
    hopDurationMs,
    inFlightSeq: newHop ? prev.inFlightSeq + 1 : prev.inFlightSeq,
    activity: deriveActivity(completed, inFlight),
    edgeStates: deriveEdgeStates(completed, inFlight),
  };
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
  services: {},
  setServices: (services) => set({ services }),
  setLiveStats: (queues) =>
    set((prev) => ({
      ...(prev.statsSource === 'trace'
        ? { completed: [], inFlight: null, activity: {}, edgeStates: {} }
        : {}),
      stats: keepUnchanged(prev.stats, liveStats(queues)),
      statsSource: 'live',
    })),
  setLiveTrace: (trace) =>
    set((prev) => ({
      ...traceChange(prev, trace),
      // Los contadores de la simulación no valen en vivo: hasta que lleguen los de LocalStack,
      // ninguno.
      ...(prev.statsSource === 'trace' ? { stats: {} } : {}),
      statsSource: 'live',
    })),
  path: null,
  setPath: (path) => set({ path }),
  focus: null,
  setFocus: (focus) => set({ focus }),
  setTrace: (trace) => {
    const prev = get();
    set({
      ...traceChange(prev, trace),
      statsSource: 'trace',
      stats: keepUnchanged(prev.stats, deriveStats(trace.completed)),
    });
  },
  seenEvents: {},
  noteEvents: (hops) =>
    set((prev) => {
      const seenEvents = withEvents(prev.seenEvents, hops);
      return seenEvents === prev.seenEvents ? prev : { seenEvents };
    }),
  forgetEvents: () => set({ seenEvents: {} }),
  clear: () =>
    set({
      seenEvents: {},
      completed: [],
      inFlight: null,
      stats: {},
      activity: {},
      edgeStates: {},
      focus: null,
      statsSource: 'trace',
      services: {},
    }),
  selectNode: (id) => set({ selectedNodeId: id }),
}));

export const useNodeStats = (id: string) => useFlowStore((s) => s.stats[id] ?? EMPTY_STATS);
export const useNodeActivity = (id: string) => useFlowStore((s) => s.activity[id] ?? 'idle');
export const useNodeService = (id: string): ServiceHealth | undefined =>
  useFlowStore((s) => s.services[id]);
export const useEdgeState = (id: string) => useFlowStore((s) => s.edgeStates[id] ?? 'idle');

/** Vecindario directo (1 salto) de uno o varios recursos en el grafo. */
export function neighborhoodOf(graph: Graph, nodeIds: readonly string[]): TracePath {
  const roots = new Set(nodeIds);
  const nodes = new Set(nodeIds);
  const edges = new Set<string>();
  for (const e of graph.edges) {
    if (roots.has(e.source) || roots.has(e.target)) {
      nodes.add(e.source);
      nodes.add(e.target);
      edges.add(edgeKey(e.source, e.target));
    }
  }
  return { nodes, edges };
}

/** Hay un recorrido elegido y en marcha (o ya hecho): lo que no participa se atenúa. */
type DimInput = Pick<FlowState, 'path' | 'completed' | 'inFlight'> & {
  focus?: TracePath | null;
};
const traceDimming = (s: DimInput) =>
  s.path !== null && (s.completed.length > 0 || s.inFlight !== null);

export const nodeDimmed = (s: DimInput, id: string) =>
  traceDimming(s) ? !s.path?.nodes.has(id) : Boolean(s.focus && !s.focus.nodes.has(id));
export const edgeDimmed = (s: DimInput, key: string) =>
  traceDimming(s) ? !s.path?.edges.has(key) : Boolean(s.focus && !s.focus.edges.has(key));
export const edgeFocused = (s: DimInput, key: string) =>
  !traceDimming(s) && Boolean(s.focus?.edges.has(key));

export const useNodeDimmed = (id: string) => useFlowStore((s) => nodeDimmed(s, id));
export const useEdgeDimmed = (key: string) => useFlowStore((s) => edgeDimmed(s, key));

/** De más a menos llamativo: una conexión que junta varias se pinta como la más viva. */
const EDGE_RANK: Record<EdgeState, number> = {
  'active-error': 4,
  active: 3,
  error: 2,
  done: 1,
  idle: 0,
};

/** El estado más vivo de varias conexiones (las que junta una caja plegada). */
export function strongestEdgeState(states: readonly EdgeState[]): EdgeState {
  return states.reduce<EdgeState>((a, b) => (EDGE_RANK[b] > EDGE_RANK[a] ? b : a), 'idle');
}

export const useEdgesState = (keys: readonly string[]) =>
  useFlowStore((s) => strongestEdgeState(keys.map((k) => s.edgeStates[k] ?? 'idle')));
export const useEdgesDimmed = (keys: readonly string[]) =>
  useFlowStore((s) => keys.every((k) => edgeDimmed(s, k)));
export const useEdgesFocused = (keys: readonly string[]) =>
  useFlowStore((s) => keys.some((k) => edgeFocused(s, k)));

/** Lo que pasa dentro de una caja plegada, sumado: así la tarjeta avisa sin desplegarse. */
export interface FoldedActivity {
  activity: NodeActivity;
  /** Mensajes esperando en sus colas, sin contar las DLQ. */
  queued: number;
  /** Mensajes en sus DLQ. */
  inDlq: number;
  /** Mensajes que han pasado por ella en el recorrido. */
  count: number;
  errors: number;
  /** Servicios propios que contestan con un error, y los que no contestan (ADR 0013). */
  failing: number;
  unreachable: number;
  dimmed: boolean;
}

export const useFoldedActivity = (
  members: readonly string[],
  dlqs: readonly string[],
): FoldedActivity =>
  useFlowStore(
    useShallow((s) => {
      const activities = members.map((id) => s.activity[id] ?? 'idle');
      const stats = members.map((id) => s.stats[id] ?? EMPTY_STATS);
      const dlq = new Set(dlqs);
      return {
        activity: activities.includes('error')
          ? 'error'
          : activities.includes('running')
            ? 'running'
            : 'idle',
        queued: members.reduce((n, id, i) => n + (dlq.has(id) ? 0 : stats[i]!.queued), 0),
        inDlq: members.reduce((n, id, i) => n + (dlq.has(id) ? stats[i]!.queued : 0), 0),
        count: stats.reduce((n, st) => n + (st.received || st.sent), 0),
        errors: stats.reduce((n, st) => n + st.errors, 0),
        failing: members.filter((id) => s.services[id]?.status === 'down').length,
        unreachable: members.filter((id) => s.services[id]?.status === 'unreachable').length,
        dimmed: members.every((id) => nodeDimmed(s, id)),
      };
    }),
  );
