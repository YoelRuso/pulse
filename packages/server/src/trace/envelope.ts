// Lectura del cuerpo de un mensaje (ADR 0010). Los servicios de AWS envuelven lo que entregan en
// un sobre que dice de dónde viene: SNS nombra su tópico, S3 su bucket, EventBridge su evento y un
// destino de Lambda su función. Se desenvuelven capa a capa hasta llegar a lo que escribió la app.
import { z } from 'zod';
import { bucketArn } from '../discovery/s3.js';

/** Quién entregó una capa del mensaje, según el propio mensaje. */
export type Origin =
  | { service: 'sns'; topicArn: string; messageId: string; at?: string }
  | { service: 's3'; bucketArn: string; event: string; key: string; at?: string }
  | { service: 'events'; eventId: string; detailType: string; at?: string }
  | { service: 'lambda'; functionArn: string; failed: boolean; requestId?: string; at?: string };

export interface Envelope {
  /** Del más antiguo al más cercano: un evento de EventBridge publicado en SNS da `[events, sns]`. */
  origins: Origin[];
  /** Lo que escribió la app, ya sin sobres (JSON si lo era, texto si no). */
  payload: unknown;
  correlationId?: string;
  /** Tipo de mensaje: `detail-type` de EventBridge, evento de S3 o el campo `type` de la app. */
  event?: string;
}

const SnsNotification = z.object({
  Type: z.literal('Notification'),
  MessageId: z.string().min(1),
  TopicArn: z.string().min(1),
  Message: z.string(),
  Timestamp: z.string().optional(),
  MessageAttributes: z.record(z.string(), z.object({ Value: z.string() })).optional(),
});

const EventBridgeEvent = z.object({
  id: z.string().min(1),
  'detail-type': z.string(),
  source: z.string(),
  time: z.string().optional(),
  detail: z.unknown(),
});

const S3Notification = z.object({
  Records: z
    .array(
      z.object({
        eventSource: z.literal('aws:s3'),
        eventName: z.string(),
        eventTime: z.string().optional(),
        s3: z.object({
          bucket: z.object({ name: z.string().min(1) }),
          object: z.object({ key: z.string() }),
        }),
      }),
    )
    .min(1),
});

/** Registro que deja un destino de Lambda (`OnSuccess` / `OnFailure`). */
const LambdaDestination = z.object({
  timestamp: z.string().optional(),
  requestContext: z.object({
    requestId: z.string().optional(),
    functionArn: z.string().min(1),
    condition: z.string(),
  }),
  requestPayload: z.unknown(),
});

/** Nombres habituales del identificador de correlación, en el orden en que se buscan. */
export const CORRELATION_KEYS = [
  'correlationId',
  'correlation_id',
  'correlationID',
  'traceId',
  'trace_id',
] as const;

const EVENT_KEYS = ['type', 'event', 'eventType'] as const;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Primer valor de texto o número con uno de esos nombres, arriba o (con `deep`) un nivel por
 * debajo, como en `{ "metadata": { "correlationId": … } }`.
 */
function findKey(value: unknown, keys: readonly string[], deep: boolean): string | undefined {
  if (!isObject(value)) return undefined;
  for (const key of keys) {
    const v = value[key];
    if (typeof v === 'string' && v.length > 0) return v;
    if (typeof v === 'number') return String(v);
  }
  if (!deep) return undefined;
  for (const child of Object.values(value)) {
    if (!isObject(child)) continue;
    for (const key of keys) {
      const v = child[key];
      if (typeof v === 'string' && v.length > 0) return v;
    }
  }
  return undefined;
}

/** Nombres hasta el identificador de correlación, sacados de `correlationIdPath` (ADR 0013). */
export type CorrelationKeys = readonly string[];

/** El texto o número que hay al final de esos nombres, si lo hay. */
export function readPath(value: unknown, keys: CorrelationKeys): string | undefined {
  let current = value;
  for (const key of keys) {
    if (!isObject(current) || !Object.hasOwn(current, key)) return undefined;
    current = current[key];
  }
  if (typeof current === 'string' && current.length > 0) return current;
  if (typeof current === 'number') return String(current);
  return undefined;
}

/**
 * Identificador de correlación de un valor ya leído: primero donde dice el proyecto, si lo dice, y
 * si no, con los mismos nombres que el resto de Pulse.
 */
export function findCorrelationId(value: unknown, keys?: CorrelationKeys): string | undefined {
  return (keys && readPath(value, keys)) ?? findKey(value, CORRELATION_KEYS, true);
}

/** Quita el alias o la versión: `…:function:f:$LATEST` es el mismo nodo que `…:function:f`. */
export function functionBaseArn(arn: string): string {
  const parts = arn.split(':');
  return parts.length > 7 && parts[5] === 'function' ? parts.slice(0, 7).join(':') : arn;
}

/** Como mucho estas capas: más sería un mensaje hecho a propósito para dar vueltas. */
const MAX_LAYERS = 4;

/**
 * Desenvuelve un mensaje. Con `keys`, el identificador de correlación se busca primero ahí, en el
 * contenido ya desenvuelto: la ruta del proyecto gana a los nombres habituales.
 */
export function readEnvelope(body: string, keys?: CorrelationKeys): Envelope {
  const outerFirst: Origin[] = [];
  let value: unknown = parseJson(body);
  let correlationId: string | undefined;
  let event: string | undefined;

  for (let layer = 0; layer < MAX_LAYERS; layer += 1) {
    const sns = SnsNotification.safeParse(value);
    if (sns.success) {
      const n = sns.data;
      outerFirst.push({
        service: 'sns',
        topicArn: n.TopicArn,
        messageId: n.MessageId,
        ...(n.Timestamp ? { at: n.Timestamp } : {}),
      });
      // Un atributo del mensaje también vale como identificador de correlación.
      for (const key of CORRELATION_KEYS) {
        const attr = n.MessageAttributes?.[key]?.Value;
        if (attr && correlationId === undefined) correlationId = attr;
      }
      value = parseJson(n.Message);
      continue;
    }
    const ev = EventBridgeEvent.safeParse(value);
    if (ev.success) {
      const e = ev.data;
      outerFirst.push({
        service: 'events',
        eventId: e.id,
        detailType: e['detail-type'],
        ...(e.time ? { at: e.time } : {}),
      });
      event ??= e['detail-type'];
      value = e.detail;
      continue;
    }
    const s3 = S3Notification.safeParse(value);
    if (s3.success) {
      const r = s3.data.Records[0]!;
      outerFirst.push({
        service: 's3',
        bucketArn: bucketArn(r.s3.bucket.name),
        event: r.eventName,
        key: r.s3.object.key,
        ...(r.eventTime ? { at: r.eventTime } : {}),
      });
      event ??= r.eventName;
      value = r.s3.object;
      break;
    }
    const dest = LambdaDestination.safeParse(value);
    if (dest.success) {
      const d = dest.data;
      outerFirst.push({
        service: 'lambda',
        functionArn: functionBaseArn(d.requestContext.functionArn),
        failed: d.requestContext.condition !== 'Success',
        ...(d.requestContext.requestId ? { requestId: d.requestContext.requestId } : {}),
        ...(d.timestamp ? { at: d.timestamp } : {}),
      });
      value = d.requestPayload;
      continue;
    }
    break;
  }

  correlationId = (keys && readPath(value, keys)) ?? correlationId;
  correlationId ??= findKey(value, CORRELATION_KEYS, true);
  // Solo arriba: `type` es un nombre demasiado común para buscarlo más abajo.
  event ??= findKey(value, EVENT_KEYS, false);
  return {
    origins: outerFirst.reverse(),
    payload: value,
    ...(correlationId !== undefined ? { correlationId } : {}),
    ...(event !== undefined ? { event } : {}),
  };
}
