// Lo que el backend empuja por `GET /api/events` mientras el modo En vivo está abierto (ADR 0008).
// Cada mensaje SSE lleva uno de estos eventos en JSON; el front los valida antes de usarlos.
import { z } from 'zod';
import { Execution, Topology } from './model.js';

/**
 * Latido del canal: un evento SSE con este nombre, aparte de los `LiveEvent`. Lo oye el front (un
 * comentario SSE no llegaría a JavaScript) y así sabe que el canal sigue vivo aunque no cambie
 * nada. Hace falta porque un proxy puede dejar la conexión abierta y muda si el backend cae.
 */
export const HEARTBEAT_EVENT = 'heartbeat';
/** Cada cuánto late el canal. */
export const HEARTBEAT_MS = 5000;

const Count = z.number().int().min(0);

/** Lo que dice SQS de una cola. Son aproximaciones: la propia SQS no da números exactos. */
export const QueueStats = z.object({
  /** Esperando a que alguien los reciba. */
  visible: Count,
  /** Recibidos por un consumidor que aún no los ha borrado: se están procesando. */
  inFlight: Count,
  /** Enviados con retraso: aún no se pueden recibir. */
  delayed: Count,
});
export type QueueStats = z.infer<typeof QueueStats>;

/**
 * Salud de un servicio propio de `pulse.config.json` (ADR 0013): `up` si su URL responde 2xx,
 * `down` si responde otra cosa y `unreachable` si no responde a tiempo.
 */
export const ServiceHealth = z.object({
  status: z.enum(['up', 'down', 'unreachable']),
  /** Código HTTP de la respuesta, si la hubo. */
  code: z.number().int().min(100).max(599).optional(),
});
export type ServiceHealth = z.infer<typeof ServiceHealth>;

export const LiveEvent = z.discriminatedUnion('type', [
  /** Contadores de las colas, por id de nodo (el ARN de la cola). */
  z.object({
    type: z.literal('stats'),
    at: z.iso.datetime(),
    queues: z.record(z.string(), QueueStats),
  }),
  /** La arquitectura ha cambiado: se ha creado o borrado algún recurso. */
  z.object({ type: z.literal('topology'), topology: Topology }),
  /** LocalStack ha dejado de responder, o vuelve a hacerlo. */
  z.object({ type: z.literal('health'), reachable: z.boolean(), endpoint: z.string() }),
  /**
   * Una ejecución nueva o que ha crecido (ADR 0010). Llega entera: quien la recibe sustituye la
   * que tuviera con el mismo id.
   */
  z.object({ type: z.literal('trace'), execution: Execution }),
  /** Salud de los servicios propios, por id de nodo. Solo llega si alguno tiene URL de salud. */
  z.object({
    type: z.literal('services'),
    at: z.iso.datetime(),
    services: z.record(z.string(), ServiceHealth),
  }),
]);
export type LiveEvent = z.infer<typeof LiveEvent>;
