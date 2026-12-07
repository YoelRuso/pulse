// Etiquetas de los recursos descubiertos (ADR 0011). Solo se leen: dicen el dominio de cada uno.
// Un recurso cuyas etiquetas no se pueden leer se queda sin ellas; el descubrimiento sigue.
import { GetBucketTaggingCommand } from '@aws-sdk/client-s3';
import { ListTagsForResourceCommand as ListEventBridgeTags } from '@aws-sdk/client-eventbridge';
import { ListTagsCommand as ListLambdaTags } from '@aws-sdk/client-lambda';
import { ListTagsForResourceCommand as ListSchedulerTags } from '@aws-sdk/client-scheduler';
import { ListTagsForResourceCommand as ListSnsTags } from '@aws-sdk/client-sns';
import { ListQueueTagsCommand } from '@aws-sdk/client-sqs';
import type { GraphNode } from '@pulse/shared';
import { resourceName } from './arn.js';
import type { AwsClients } from './clients.js';
import type { Tags } from './domains.js';

/** Lee las etiquetas de unos nodos. Devuelve solo los que tienen alguna. */
export type TagReader = (nodes: readonly GraphNode[]) => Promise<Map<string, Tags>>;

/** Peticiones de etiquetas a la vez: LocalStack es local, pero no hace falta lanzarlas todas. */
const CONCURRENCY = 8;

const fromList = (list: readonly { Key?: string | undefined; Value?: string | undefined }[] = []) =>
  Object.fromEntries(list.flatMap((t) => (t.Key ? [[t.Key, t.Value ?? '']] : [])));

export function awsTagReader(clients: AwsClients): TagReader {
  const read = async (node: GraphNode): Promise<Tags | undefined> => {
    switch (node.kind) {
      case 'topic': {
        const r = await clients.sns.send(new ListSnsTags({ ResourceArn: node.id }));
        return fromList(r.Tags);
      }
      case 'queue': {
        // El descubrimiento guarda la URL de la cola en `resource`: es lo que pide SQS.
        if (!node.resource) return undefined;
        const r = await clients.sqs.send(new ListQueueTagsCommand({ QueueUrl: node.resource }));
        return r.Tags;
      }
      case 'lambda': {
        const r = await clients.lambda.send(new ListLambdaTags({ Resource: node.id }));
        return r.Tags;
      }
      case 'bucket': {
        const r = await clients.s3.send(
          new GetBucketTaggingCommand({ Bucket: resourceName(node.id) }),
        );
        return fromList(r.TagSet);
      }
      case 'eventbus': {
        const r = await clients.events.send(new ListEventBridgeTags({ ResourceARN: node.id }));
        return fromList(r.Tags);
      }
      case 'schedule': {
        // Las reglas programadas de EventBridge también salen como programación.
        const service = node.id.includes(':events:') ? 'events' : 'scheduler';
        if (service === 'events') {
          const r = await clients.events.send(new ListEventBridgeTags({ ResourceARN: node.id }));
          return fromList(r.Tags);
        }
        const r = await clients.scheduler.send(new ListSchedulerTags({ ResourceArn: node.id }));
        return fromList(r.Tags);
      }
      default:
        return undefined;
    }
  };

  return async (nodes) => {
    const out = new Map<string, Tags>();
    const queue = [...nodes];
    const worker = async () => {
      for (let node = queue.shift(); node; node = queue.shift()) {
        // Sin etiquetas (un bucket sin `TagSet` da error) o sin permiso: se sigue sin ellas.
        const tags = await read(node).catch(() => undefined);
        if (tags && Object.keys(tags).length > 0) out.set(node.id, tags);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    return out;
  };
}
