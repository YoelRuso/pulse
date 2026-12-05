// Modelo de datos compartido entre el backend y el front (README, sección 6).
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
]);
export type NodeKind = z.infer<typeof NodeKind>;

export const GraphNode = z.object({
  id: z.string().min(1), // ARN o id propio
  kind: NodeKind,
  label: z.string(),
  subtitle: z.string().optional(),
  resource: z.string().optional(), // ARN, URL de cola, URL de salud…
  group: z.string().optional(),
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

export const HopStatus = z.enum(['ok', 'error', 'dlq']);
export type HopStatus = z.infer<typeof HopStatus>;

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
});
export type Hop = z.infer<typeof Hop>;

export const Execution = z.object({
  id: z.string().min(1),
  correlationId: z.string().optional(),
  hops: z.array(Hop),
});
export type Execution = z.infer<typeof Execution>;
