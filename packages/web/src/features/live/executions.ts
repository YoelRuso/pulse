import type { Execution, Hop, HopStatus } from '@pulse/shared';

/** Cuántas ejecuciones se guardan: las más antiguas se descartan para no crecer sin fin. */
export const EXECUTION_LIMIT = 200;

/**
 * Mete una ejecución en la lista, la más reciente primero. Si el id ya estaba, la sustituye (cada
 * evento trae la ejecución entera) y la sube arriba. Recorta por el final.
 */
export function upsertExecution(
  list: readonly Execution[],
  execution: Execution,
  limit = EXECUTION_LIMIT,
): Execution[] {
  return [execution, ...list.filter((e) => e.id !== execution.id)].slice(0, limit);
}

export const firstHop = (execution: Execution): Hop | undefined => execution.hops[0];

export const lastHop = (execution: Execution): Hop | undefined => execution.hops.at(-1);

/** El resultado de la ejecución entera: la DLQ manda sobre el error, y este sobre el OK. */
export function executionOutcome(execution: Execution): HopStatus {
  if (execution.hops.some((h) => h.status === 'dlq')) return 'dlq';
  if (execution.hops.some((h) => h.status === 'error')) return 'error';
  return 'ok';
}

/** La hora (ISO) del salto más reciente; las fechas ISO en UTC se ordenan como texto. */
export function lastHopAt(execution: Execution): string | undefined {
  let latest: string | undefined;
  for (const hop of execution.hops) {
    if (latest === undefined || Date.parse(hop.at) > Date.parse(latest)) latest = hop.at;
  }
  return latest;
}

/** Si algún salto se dedujo de las conexiones del grafo en vez de verse en un mensaje. */
export const hasInferred = (execution: Execution): boolean =>
  execution.hops.some((h) => h.evidence === 'inferred');
