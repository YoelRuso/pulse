// Mensajes de un recurso en vivo, para su detalle. Lógica pura: sin React.
import type { Execution, HopEvidence, HopStatus } from '@pulse/shared';

/** Un mensaje que ha llegado a un recurso en alguna de las ejecuciones vistas. */
export interface RecentMessage {
  /** Único en la lista: la ejecución y el salto. */
  key: string;
  executionId: string;
  correlationId?: string;
  at: string;
  from: string;
  status: HopStatus;
  evidence?: HopEvidence;
  message: unknown;
}

/** Lo que se enseña de los últimos mensajes de un recurso. */
export const RECENT_LIMIT = 20;

/**
 * Los mensajes que han llegado a un recurso, los más recientes primero. Sirve para lo que no
 * guarda mensajes (un tópico, un bus, una Lambda): lo que se sabe es lo que ha pasado por él.
 */
export function recentMessages(
  executions: readonly Execution[],
  nodeId: string,
  limit = RECENT_LIMIT,
): RecentMessage[] {
  const out: RecentMessage[] = [];
  for (const execution of executions) {
    execution.hops.forEach((hop, i) => {
      if (hop.to !== nodeId) return;
      out.push({
        key: `${execution.id}#${i}`,
        executionId: execution.id,
        ...(execution.correlationId !== undefined
          ? { correlationId: execution.correlationId }
          : {}),
        at: hop.at,
        from: hop.from,
        status: hop.status,
        ...(hop.evidence !== undefined ? { evidence: hop.evidence } : {}),
        message: hop.message,
      });
    });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}

/** El cuerpo listo para leer: JSON con sangría si lo es, el texto tal cual si no. */
export function formatBody(body: unknown): string {
  if (body === undefined || body === null) return '';
  if (typeof body !== 'string') return JSON.stringify(body, null, 2) ?? String(body);
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
