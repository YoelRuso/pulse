// Mensajes que hay en cada cola, leídos sin consumirlos (ADR 0010). Usa el endpoint de desarrollo
// de LocalStack `/_aws/sqs/messages`, que devuelve los mensajes sin recibirlos: no cambia su
// visibilidad ni su contador de recepciones, así que el proyecto observado no nota nada.
import type { SQSClient } from '@aws-sdk/client-sqs';
import { z } from 'zod';
import { LocalStackUnreachableError } from '../discovery/discover.js';
import { collectSqs } from '../discovery/sqs.js';
import { isSpyName } from '../spies/naming.js';

/** Un mensaje que está en una cola en el momento de mirarla. */
export interface PeekedMessage {
  /** Id del nodo de la cola en el grafo: su ARN, o su URL si no lo tiene. */
  queue: string;
  messageId: string;
  body: string;
  /** Cuándo llegó a la cola. */
  sentAt: string;
  /** Veces que un consumidor lo ha recibido: más de una son reintentos. */
  receiveCount: number;
  /** Solo en una DLQ: la cola de la que viene (atributo `DeadLetterQueueSourceArn`). */
  deadLetterSource?: string;
}

const Attribute = z.object({ Name: z.string(), Value: z.string() });
const RawMessage = z.object({
  MessageId: z.string().min(1),
  Body: z.string(),
  // Con un solo elemento, LocalStack lo da como objeto y no como lista (viene de XML).
  Attribute: z.union([Attribute, z.array(Attribute)]).optional(),
});
type RawMessage = z.infer<typeof RawMessage>;

const PeekBody = z.object({
  ReceiveMessageResponse: z.object({
    ReceiveMessageResult: z
      .object({ Message: z.union([RawMessage, z.array(RawMessage)]).nullish() })
      .nullish(),
  }),
});

export interface QueuePeek {
  queue: string;
  messages: RawMessage[];
}

/** LocalStack responde, pero no tiene el endpoint de desarrollo (otra versión u otro emulador). */
export class PeekUnavailableError extends Error {
  constructor(status: number) {
    super(`LocalStack no deja leer las colas sin consumirlas (HTTP ${status})`);
    this.name = 'PeekUnavailableError';
  }
}

const list = <T>(value: T | T[] | null | undefined): T[] =>
  value === null || value === undefined ? [] : Array.isArray(value) ? value : [value];

/**
 * Los mensajes de una cola. `endpoint` ya validado como local por quien llama; la URL de la cola
 * es la que dio LocalStack al listarla y solo viaja como parámetro, nunca como destino.
 */
export async function peekQueue(
  endpoint: string,
  url: string,
  queue: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 2000,
): Promise<QueuePeek> {
  const params = new URLSearchParams({
    QueueUrl: url,
    // También los que un consumidor tiene entre manos o van con retraso.
    ShowInvisible: 'true',
    ShowDelayed: 'true',
  });
  let res: Response;
  try {
    res = await fetchFn(`${endpoint}/_aws/sqs/messages?${params}`, {
      headers: { Accept: 'application/json' },
      // No seguir redirecciones: el destino ya está validado como LocalStack local.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // Tardar no es estar caído: una Lambda que arranca en frío puede ocupar a LocalStack.
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('LocalStack tarda en responder al leer los mensajes de una cola', {
        cause: error,
      });
    }
    throw new LocalStackUnreachableError(error);
  }
  if (res.status === 400) {
    // La cola se ha borrado entre listarla y leerla: no hay nada que ver. Otro 400 es que esta
    // versión no entiende la petición, y eso sí se cuenta.
    if ((await res.text()).includes('NonExistentQueue')) return { queue, messages: [] };
    throw new PeekUnavailableError(res.status);
  }
  if (!res.ok) throw new PeekUnavailableError(res.status);
  const parsed = PeekBody.safeParse(await res.json());
  if (!parsed.success) throw new PeekUnavailableError(res.status);
  return {
    queue,
    messages: list(parsed.data.ReceiveMessageResponse.ReceiveMessageResult?.Message),
  };
}

/** Los mensajes de todas las colas, salvo las espía. */
export async function collectPeek(
  sqs: SQSClient,
  endpoint: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 2000,
): Promise<QueuePeek[]> {
  // Las colas espía las lee su gestor (y las vacía): aquí no son parte de la arquitectura.
  const queues = (await collectSqs(sqs, ['QueueArn'])).filter(({ url }) => !isSpyName(url));
  return Promise.all(
    queues.map(({ url, attributes }) =>
      peekQueue(endpoint, url, attributes.QueueArn ?? url, fetchFn, timeoutMs),
    ),
  );
}

/** Milisegundos desde 1970 (como los da SQS) en ISO 8601; si no se entienden, ahora. */
function isoFromMillis(value: string | undefined, now: Date): string {
  const ms = Number(value);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : now.toISOString();
}

export function translatePeek(peeks: readonly QueuePeek[], now = new Date()): PeekedMessage[] {
  const out: PeekedMessage[] = [];
  for (const { queue, messages } of peeks) {
    for (const m of messages) {
      const attrs = new Map(list(m.Attribute).map((a) => [a.Name, a.Value]));
      const receives = Number(attrs.get('ApproximateReceiveCount'));
      const source = attrs.get('DeadLetterQueueSourceArn');
      out.push({
        queue,
        messageId: m.MessageId,
        body: m.Body,
        sentAt: isoFromMillis(attrs.get('SentTimestamp'), now),
        receiveCount: Number.isInteger(receives) && receives > 0 ? receives : 0,
        ...(source ? { deadLetterSource: source } : {}),
      });
    }
  }
  return out;
}
