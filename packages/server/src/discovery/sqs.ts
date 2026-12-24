// Colas SQS y su cola de mensajes fallidos: cola → DLQ (docs/design.md, sección 3).
import {
  GetQueueAttributesCommand,
  paginateListQueues,
  type QueueAttributeName,
  type SQSClient,
} from '@aws-sdk/client-sqs';
import { z } from 'zod';
import { isSpyName } from '../spies/naming.js';
import { resourceName } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface QueueSnapshot {
  url: string;
  attributes: Record<string, string>;
}

const ATTRIBUTES = ['QueueArn', 'RedrivePolicy', 'FifoQueue'] as const;

/**
 * Las colas con los atributos pedidos. Leer atributos no recibe ni borra mensajes: no cambia nada
 * de la cola.
 */
export async function collectSqs(
  client: SQSClient,
  attributeNames: readonly string[] = ATTRIBUTES,
): Promise<QueueSnapshot[]> {
  const urls: string[] = [];
  for await (const page of paginateListQueues({ client }, {})) urls.push(...(page.QueueUrls ?? []));
  return Promise.all(
    urls.map(async (url) => {
      const res = await client.send(
        new GetQueueAttributesCommand({
          QueueUrl: url,
          AttributeNames: [...attributeNames] as QueueAttributeName[],
        }),
      );
      return { url, attributes: res.Attributes ?? {} };
    }),
  );
}

/** La `RedrivePolicy` llega como JSON dentro de un texto: se valida como cualquier dato externo. */
const RedrivePolicy = z.object({ deadLetterTargetArn: z.string().min(1) });

function deadLetterTarget(policy: string | undefined): string | null {
  if (!policy) return null;
  try {
    const parsed = RedrivePolicy.safeParse(JSON.parse(policy));
    return parsed.success ? parsed.data.deadLetterTargetArn : null;
  } catch {
    return null;
  }
}

export function translateSqs(queues: readonly QueueSnapshot[]): Fragment {
  const fragment: Fragment = { nodes: [], edges: [] };
  const dlqs = new Set<string>();

  for (const { url, attributes } of queues) {
    // Las colas espía las crea Pulse, no el usuario: no forman parte de su arquitectura.
    if (isSpyName(attributes.QueueArn ?? url)) continue;
    // Sin ARN no hay forma de enlazar la cola con quien le escribe: se pinta con su URL.
    const arn = attributes.QueueArn;
    const id = arn ?? url;
    fragment.nodes.push({
      id,
      kind: 'queue',
      // La URL de una cola acaba en su nombre: `…/000000000000/pedidos`.
      label: arn ? resourceName(arn) : (url.split('/').at(-1) ?? url),
      subtitle: attributes.FifoQueue === 'true' ? 'Cola FIFO' : 'Cola estándar',
      resource: url,
    });
    const dlq = deadLetterTarget(attributes.RedrivePolicy);
    if (dlq) {
      dlqs.add(dlq);
      fragment.edges.push(discoveredEdge(id, dlq));
    }
  }

  for (const node of fragment.nodes) if (dlqs.has(node.id)) node.dlq = true;
  return fragment;
}

export function sqsDiscoverer(client: SQSClient): Discoverer {
  return { service: 'SQS', run: async () => translateSqs(await collectSqs(client)) };
}
