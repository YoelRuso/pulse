// Cálculos puros sobre la traza de saltos. No saben de dónde vienen los saltos (simulación o en
// vivo): solo reciben los completados y el que está en curso.
import type { Hop } from '@pulse/shared';

export interface NodeStats {
  received: number;
  sent: number;
  errors: number;
  /** Mensajes que han entrado y aún no han salido. Solo tiene sentido en las colas. */
  queued: number;
  /** Mensajes que un consumidor tiene entre manos. Solo lo sabe el modo En vivo (SQS). */
  inFlight: number;
  /** Mensajes enviados con retraso que aún no se pueden recibir. Solo en vivo. */
  delayed: number;
}

export type NodeActivity = 'idle' | 'running' | 'error';

export type EdgeState = 'idle' | 'active' | 'active-error' | 'done' | 'error';

export const EMPTY_STATS: NodeStats = {
  received: 0,
  sent: 0,
  errors: 0,
  queued: 0,
  inFlight: 0,
  delayed: 0,
};

export const edgeKey = (from: string, to: string) => `${from}>${to}`;

/**
 * Contadores por nodo. Un salto con error solo cuenta como error en el destino: el mensaje no
 * llegó a consumirse y sigue en la cola de origen.
 */
export function deriveStats(completed: readonly Hop[]): Record<string, NodeStats> {
  const stats: Record<string, NodeStats> = {};
  const at = (id: string) => (stats[id] ??= { ...EMPTY_STATS });
  for (const hop of completed) {
    if (hop.status === 'error') {
      at(hop.to).errors += 1;
      continue;
    }
    at(hop.to).received += 1;
    at(hop.to).queued += 1;
    at(hop.from).sent += 1;
    at(hop.from).queued -= 1;
  }
  for (const s of Object.values(stats)) s.queued = Math.max(0, s.queued);
  return stats;
}

/**
 * Qué nodos destacan ahora: el que envía el salto en curso, o el destino del último salto si
 * falló (el fallo se queda a la vista aunque el recorrido termine).
 */
export function deriveActivity(
  completed: readonly Hop[],
  inFlight: Hop | null,
): Record<string, NodeActivity> {
  if (inFlight) return { [inFlight.from]: 'running' };
  const last = completed.at(-1);
  return last?.status === 'error' ? { [last.to]: 'error' } : {};
}

/** El último mensaje que recibió (`in`) o envió (`out`) un nodo en la traza completada. */
export function lastHopFor(
  completed: readonly Hop[],
  nodeId: string,
  direction: 'in' | 'out',
): Hop | null {
  for (let i = completed.length - 1; i >= 0; i--) {
    const hop = completed[i];
    if (hop && (direction === 'in' ? hop.to : hop.from) === nodeId) return hop;
  }
  return null;
}

export type RowStatus = 'running' | Hop['status'];

export interface TraceRow {
  index: number;
  hop: Hop;
  status: RowStatus;
}

/** Filas de la tabla de ejecución: los saltos terminados y, al final, el que está en curso. */
export function toRows(completed: readonly Hop[], inFlight: Hop | null): TraceRow[] {
  const rows: TraceRow[] = completed.map((hop, index) => ({ index, hop, status: hop.status }));
  if (inFlight) rows.push({ index: rows.length, hop: inFlight, status: 'running' });
  return rows;
}

export function deriveEdgeStates(
  completed: readonly Hop[],
  inFlight: Hop | null,
): Record<string, EdgeState> {
  const states: Record<string, EdgeState> = {};
  for (const hop of completed) {
    const key = edgeKey(hop.from, hop.to);
    if (hop.status === 'error') states[key] ??= 'error';
    else states[key] = 'done';
  }
  if (inFlight) {
    states[edgeKey(inFlight.from, inFlight.to)] =
      inFlight.status === 'ok' ? 'active' : 'active-error';
  }
  return states;
}

/**
 * Añade los eventos de unos saltos a los que ya se conocían de cada conexión. Los nuevos van detrás:
 * así los que ya se leían no cambian de sitio. Si no hay ninguno nuevo, devuelve el mismo objeto.
 */
export function withEvents(
  seen: Readonly<Record<string, readonly string[]>>,
  hops: readonly Pick<Hop, 'from' | 'to' | 'event'>[],
): Readonly<Record<string, readonly string[]>> {
  let next = seen;
  for (const { from, to, event } of hops) {
    if (!event) continue;
    const key = edgeKey(from, to);
    const known = next[key] ?? [];
    if (known.includes(event)) continue;
    next = { ...next, [key]: [...known, event] };
  }
  return next;
}

/** Los recursos por los que ya ha pasado la traza, contando el salto en curso. */
export function touchedNodes(completed: readonly Hop[], inFlight: Hop | null): Set<string> {
  const ids = new Set<string>();
  for (const hop of inFlight ? [...completed, inFlight] : completed) {
    ids.add(hop.from);
    ids.add(hop.to);
  }
  return ids;
}

/** Recursos y conexiones de una lista de saltos (por ejemplo, los pasos de un escenario). */
export function pathOf(hops: readonly Pick<Hop, 'from' | 'to'>[]): {
  nodes: Set<string>;
  edges: Set<string>;
} {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  for (const { from, to } of hops) {
    nodes.add(from);
    nodes.add(to);
    edges.add(edgeKey(from, to));
  }
  return { nodes, edges };
}

export interface TraceSummary {
  /** Saltos dados, contando el que está en curso. */
  steps: number;
  /** Recursos por los que ha pasado, en el orden en que aparecen. */
  resources: string[];
  /** Saltos terminados que no fueron bien (error o DLQ). */
  failures: number;
  /** El último de ellos, para ir directo a lo que falló. */
  lastFailure: Hop | null;
}

/** Resumen de la traza para cuando no hay nada elegido. */
export function summarizeTrace(completed: readonly Hop[], inFlight: Hop | null): TraceSummary {
  const all = inFlight ? [...completed, inFlight] : completed;
  const resources = new Set<string>();
  for (const hop of all) {
    resources.add(hop.from);
    resources.add(hop.to);
  }
  const failed = completed.filter((hop) => hop.status !== 'ok');
  return {
    steps: all.length,
    resources: [...resources],
    failures: failed.length,
    lastFailure: failed.at(-1) ?? null,
  };
}
