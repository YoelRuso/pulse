// Modelo de datos compartido entre el backend y el front (docs/design.md, sección 6).
// Los esquemas Zod validan lo que llega por la red; los tipos se derivan de ellos.
import { z } from 'zod';

export const NodeKind = z.enum([
  'container',
  'app',
  'apigateway',
  'topic',
  'queue',
  'lambda',
  'bucket',
  'eventbus',
  'schedule',
  'table',
  'stream',
  'statemachine',
  // Recurso de un servicio que Pulse aún no sabe descubrir: se pinta igual, como nodo genérico.
  'other',
]);
export type NodeKind = z.infer<typeof NodeKind>;

export const GraphNode = z.object({
  id: z.string().min(1), // ARN o id propio
  kind: NodeKind,
  label: z.string(),
  subtitle: z.string().optional(),
  resource: z.string().optional(), // ARN, URL de cola, URL de salud…
  group: z.string().optional(),
  /**
   * De dónde sale el dominio: `pulse.config.json`, la etiqueta del recurso, el tema de su flujo o
   * su nombre (ADR 0011 y 0013).
   */
  groupSource: z.enum(['config', 'tag', 'flow', 'name']).optional(),
  /** Es la cola de mensajes fallidos de otra (lo dice su `RedrivePolicy`). */
  dlq: z.boolean().optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
});
export type GraphNode = z.infer<typeof GraphNode>;

export const EdgeOrigin = z.enum(['discovered', 'configured', 'observed']);
export type EdgeOrigin = z.infer<typeof EdgeOrigin>;

export const GraphEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  origin: EdgeOrigin,
});
export type GraphEdge = z.infer<typeof GraphEdge>;

export const Graph = z.object({
  nodes: z.array(GraphNode),
  edges: z.array(GraphEdge),
});
export type Graph = z.infer<typeof Graph>;

/** Un servicio que no se pudo descubrir. El resto del grafo se devuelve igualmente. */
export const DiscoveryIssue = z.object({
  service: z.string().min(1),
  message: z.string(),
});
export type DiscoveryIssue = z.infer<typeof DiscoveryIssue>;

/** Lo que devuelve el descubrimiento: el grafo, lo que falló y cuándo se hizo. */
export const Topology = z.object({
  graph: Graph,
  issues: z.array(DiscoveryIssue),
  discoveredAt: z.iso.datetime(),
});
export type Topology = z.infer<typeof Topology>;

/** Cuerpo de las respuestas de error de la API: un mensaje para quien usa Pulse. */
export const ApiError = z.object({ error: z.string() });
export type ApiError = z.infer<typeof ApiError>;

export const HopStatus = z.enum(['ok', 'error', 'dlq']);
export type HopStatus = z.infer<typeof HopStatus>;

/**
 * Cómo se sabe que hubo un salto: `observed`, porque el propio mensaje lo dice (el sobre de SNS
 * nombra su tópico, la DLQ nombra la cola de origen…); `inferred`, porque se deduce de las
 * conexiones del grafo. El lienzo los pinta distinto: Pulse no presenta una deducción como un hecho.
 */
export const HopEvidence = z.enum(['observed', 'inferred']);
export type HopEvidence = z.infer<typeof HopEvidence>;

export const Hop = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  transport: z.string(), // 'SNS Publish', 'SQS Receive', 'HTTP POST /orders'…
  event: z.string().optional(), // tipo de mensaje
  status: HopStatus,
  at: z.iso.datetime(), // ISO 8601
  correlationId: z.string().optional(),
  message: z.unknown().optional(), // el mensaje tal cual viajó (sobre del evento, petición…)
  stateChange: z.string().optional(), // cambio de estado del recurso, p. ej. 'AVAILABLE → RESERVED'
  /** Solo en vivo: la simulación reproduce un guion y no necesita decirlo. */
  evidence: HopEvidence.optional(),
});
export type Hop = z.infer<typeof Hop>;

export const Execution = z.object({
  id: z.string().min(1),
  correlationId: z.string().optional(),
  hops: z.array(Hop),
});
export type Execution = z.infer<typeof Execution>;
