// Contadores de las colas SQS para el modo En vivo: cuántos mensajes esperan, se procesan o van
// con retraso. Mismo id que el nodo de la cola en el grafo (su ARN, o su URL si no lo tiene).
import type { SQSClient } from '@aws-sdk/client-sqs';
import type { QueueStats } from '@pulse/shared';
import { collectSqs, type QueueSnapshot } from '../discovery/sqs.js';
import { isSpyName } from '../spies/naming.js';

const STATS_ATTRIBUTES = [
  'QueueArn',
  'ApproximateNumberOfMessages',
  'ApproximateNumberOfMessagesNotVisible',
  'ApproximateNumberOfMessagesDelayed',
];

export function collectQueueStats(client: SQSClient): Promise<QueueSnapshot[]> {
  return collectSqs(client, STATS_ATTRIBUTES);
}

/** Un número de SQS (llegan como texto). Lo que no se entiende cuenta como 0. */
function count(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

export function translateQueueStats(queues: readonly QueueSnapshot[]): Record<string, QueueStats> {
  const out: Record<string, QueueStats> = {};
  for (const { url, attributes: a } of queues) {
    // Las colas espía son de Pulse: no se pintan ni se cuentan.
    if (isSpyName(url)) continue;
    out[a.QueueArn ?? url] = {
      visible: count(a.ApproximateNumberOfMessages),
      inFlight: count(a.ApproximateNumberOfMessagesNotVisible),
      delayed: count(a.ApproximateNumberOfMessagesDelayed),
    };
  }
  return out;
}
