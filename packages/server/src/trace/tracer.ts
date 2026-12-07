// Correlador del recorrido en vivo (ADR 0010). Recibe lo que hay en las colas en cada lectura y
// convierte cada mensaje nuevo en saltos del grafo, agrupados en ejecuciones por identificador de
// correlación. Es lógica pura: no habla con LocalStack y se prueba con mensajes de ejemplo.
import type {
  Execution,
  Graph,
  GraphNode,
  Hop,
  HopEvidence,
  HopStatus,
  NodeKind,
} from '@pulse/shared';
import { readEnvelope, type Envelope, type Origin } from './envelope.js';
import type { PeekedMessage } from './peek.js';

export interface TracerOptions {
  /** Ejecuciones que se recuerdan; al pasarse se olvidan las que llevan más tiempo quietas. */
  limit?: number;
  /** Lo que se guarda de cada mensaje: el resto se recorta. */
  maxMessageChars?: number;
}

const SERVICE: Partial<Record<NodeKind, string>> = {
  topic: 'SNS',
  queue: 'SQS',
  lambda: 'Lambda',
  bucket: 'S3',
  eventbus: 'EventBridge',
  schedule: 'Scheduler',
};

interface GraphIndex {
  nodes: Map<string, GraphNode>;
  preds: Map<string, string[]>;
  succs: Map<string, string[]>;
}

function indexGraph(graph: Graph): GraphIndex {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const e of graph.edges) {
    preds.set(e.target, [...(preds.get(e.target) ?? []), e.source]);
    succs.set(e.source, [...(succs.get(e.source) ?? []), e.target]);
  }
  return { nodes, preds, succs };
}

/** El único vecino de ese tipo, o nada si hay ninguno o varios: Pulse no adivina. */
function single(ids: readonly string[] | undefined, index: GraphIndex, kind?: NodeKind) {
  const found = (ids ?? []).filter(
    (id) => kind === undefined || index.nodes.get(id)?.kind === kind,
  );
  return found.length === 1 ? found[0] : undefined;
}

/** Un paso del recorrido: el recurso y si el mensaje lo nombra o se ha deducido. */
interface Step {
  id: string;
  evidence: HopEvidence;
  /** Cuándo llegó el mensaje a este recurso, si el sobre lo dice. */
  at?: string;
  /** Llega aquí desde una Lambda que ha fallado (su destino `OnFailure`). */
  failed?: boolean;
}

function originId(origin: Origin): string | undefined {
  switch (origin.service) {
    case 'sns':
      return origin.topicArn;
    case 's3':
      return origin.bucketArn;
    case 'lambda':
      return origin.functionArn;
    case 'events':
      // Un evento no dice en qué bus se puso: se deduce del grafo.
      return undefined;
  }
}

/** Identificador del mensaje en su origen: une las copias que un tópico reparte a varias colas. */
function rootKey(origin: Origin | undefined): string | undefined {
  switch (origin?.service) {
    case 'sns':
      return `sns:${origin.messageId}`;
    case 'events':
      return `events:${origin.eventId}`;
    case 's3':
      return `s3:${origin.bucketArn}/${origin.key}@${origin.at ?? ''}`;
    case 'lambda':
      return origin.requestId ? `lambda:${origin.requestId}` : undefined;
    default:
      return undefined;
  }
}

/** Hora en ISO 8601 con `Z`, como exige `Hop.at`; si no se entiende, la de respaldo. */
function normalizeTime(value: string, fallback: string): string {
  const t = Date.parse(value);
  return Number.isNaN(t) ? fallback : new Date(t).toISOString();
}

function addMs(iso: string, ms: number): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t + ms).toISOString();
}

function clip(value: unknown, max: number): unknown {
  if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…` : value;
  const text = JSON.stringify(value) ?? '';
  return text.length > max ? `${text.slice(0, max)}…` : value;
}

export class Tracer {
  private readonly limit: number;
  private readonly maxMessageChars: number;
  /** Ids de los mensajes que había en cada cola en la lectura anterior. */
  private seen = new Map<string, Set<string>>();
  /** Por orden de última actividad: la primera es la que lleva más tiempo quieta. */
  private readonly executions = new Map<string, Execution>();

  constructor(options: TracerOptions = {}) {
    this.limit = options.limit ?? 200;
    this.maxMessageChars = options.maxMessageChars ?? 16_384;
  }

  /** Lo que hay ahora en las colas. Devuelve las ejecuciones que han cambiado. */
  ingest(messages: readonly PeekedMessage[], graph: Graph): Execution[] {
    const index = indexGraph(graph);
    const current = new Map<string, Set<string>>();
    const changed = new Map<string, Execution>();
    for (const msg of messages) {
      const ids = current.get(msg.queue) ?? new Set<string>();
      ids.add(msg.messageId);
      current.set(msg.queue, ids);
      // Sigue en la cola desde la lectura anterior: ya se contó.
      if (this.seen.get(msg.queue)?.has(msg.messageId)) continue;
      const execution = this.record(msg, index);
      if (execution) changed.set(execution.id, execution);
    }
    // Un mensaje que ya no está no vuelve: basta con recordar los de esta lectura.
    this.seen = current;
    return [...changed.values()];
  }

  list(): Execution[] {
    return [...this.executions.values()];
  }

  clear(): void {
    this.seen = new Map();
    this.executions.clear();
  }

  private record(msg: PeekedMessage, index: GraphIndex): Execution | null {
    const env = readEnvelope(msg.body);
    const hops = this.explain(msg, env, index);
    if (hops.length === 0) return null;

    const id = env.correlationId ?? rootKey(env.origins[0]) ?? `${msg.queue}#${msg.messageId}`;
    const previous = this.executions.get(id);
    const merged = new Map<string, Hop>();
    for (const hop of [...(previous?.hops ?? []), ...hops]) {
      const key = `${hop.from}|${hop.to}|${hop.status}`;
      const old = merged.get(key);
      // Lo visto gana a lo deducido; si no, se queda el primero.
      if (!old || (old.evidence === 'inferred' && hop.evidence === 'observed')) {
        merged.set(key, hop);
      }
    }
    const execution: Execution = {
      id,
      ...(env.correlationId !== undefined ? { correlationId: env.correlationId } : {}),
      hops: [...merged.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    };
    this.executions.delete(id);
    this.executions.set(id, execution);
    while (this.executions.size > this.limit) {
      const oldest = this.executions.keys().next().value;
      if (oldest === undefined) break;
      this.executions.delete(oldest);
    }
    return execution;
  }

  /** Los saltos que explican cómo llegó un mensaje a su cola, del primero al último. */
  private explain(msg: PeekedMessage, env: Envelope, index: GraphIndex): Hop[] {
    const entry = msg.deadLetterSource ?? msg.queue;
    const steps: Step[] = [];

    // Los sobres, del más antiguo al más cercano. Al de EventBridge le falta el bus: se busca
    // entre quienes entregan al siguiente paso.
    env.origins.forEach((origin, i) => {
      let step: Step | null = null;
      const id = originId(origin);
      if (id) step = { id, evidence: 'observed' };
      else {
        const next = env.origins[i + 1];
        const bus = single(index.preds.get((next && originId(next)) ?? entry), index, 'eventbus');
        if (bus) step = { id: bus, evidence: 'inferred' };
      }
      if (!step) return;
      // Cada servicio escribe la hora a su manera (`Z`, `+00:00`, microsegundos…).
      if (origin.at) step.at = normalizeTime(origin.at, msg.sentAt);
      if (origin.service === 'lambda' && origin.failed) step.failed = true;
      steps.push(step);
    });

    // Sin sobre: si a la cola solo le llega de un sitio, viene de ahí.
    if (steps.length === 0 && !msg.deadLetterSource) {
      const only = single(index.preds.get(entry), index);
      if (only) steps.push({ id: only, evidence: 'inferred' });
    }
    steps.push({ id: entry, evidence: 'observed', at: msg.sentAt });

    const hops: Hop[] = [];
    for (let i = 1; i < steps.length; i += 1) {
      const from = steps[i - 1]!;
      const to = steps[i]!;
      const status: HopStatus = from.failed ? 'dlq' : 'ok';
      hops.push(
        this.hop(index, from.id, to.id, status, {
          at: to.at ?? msg.sentAt,
          evidence:
            from.evidence === 'observed' && to.evidence === 'observed' ? 'observed' : 'inferred',
          env,
        }),
      );
    }

    // En una DLQ: el consumidor de la cola de origen falló tantas veces que SQS lo apartó.
    if (msg.deadLetterSource) {
      const source = msg.deadLetterSource;
      const consumer = single(index.succs.get(source), index, 'lambda');
      if (consumer) {
        hops.push(
          this.hop(index, source, consumer, 'error', {
            at: addMs(msg.sentAt, 1),
            evidence: 'inferred',
            env,
            ...(msg.receiveCount > 1 ? { attempts: msg.receiveCount } : {}),
          }),
        );
      }
      hops.push(
        this.hop(index, source, msg.queue, 'dlq', {
          at: addMs(msg.sentAt, 2),
          evidence: 'observed',
          env,
        }),
      );
    }
    return hops;
  }

  private hop(
    index: GraphIndex,
    from: string,
    to: string,
    status: HopStatus,
    info: { at: string; evidence: HopEvidence; env: Envelope; attempts?: number },
  ): Hop {
    const service = (id: string) => SERVICE[index.nodes.get(id)?.kind ?? 'other'] ?? 'AWS';
    let transport = `${service(from)} → ${status === 'dlq' ? 'DLQ' : service(to)}`;
    if (info.attempts) transport += ` (${info.attempts} intentos)`;
    return {
      from,
      to,
      transport,
      status,
      at: info.at,
      evidence: info.evidence,
      ...(info.env.event !== undefined ? { event: info.env.event } : {}),
      ...(info.env.correlationId !== undefined ? { correlationId: info.env.correlationId } : {}),
      message: clip(info.env.payload, this.maxMessageChars),
    };
  }
}
