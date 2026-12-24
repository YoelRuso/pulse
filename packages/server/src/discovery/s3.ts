// Buckets S3 y sus notificaciones: bucket → cola, tópico o Lambda (docs/design.md, sección 3).
import {
  GetBucketNotificationConfigurationCommand,
  paginateListBuckets,
  type NotificationConfiguration,
  type S3Client,
} from '@aws-sdk/client-s3';
import { unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface BucketSnapshot {
  name: string;
  notifications: NotificationConfiguration;
}

/** El ARN de un bucket no lleva región ni cuenta: solo depende del nombre. */
export function bucketArn(name: string): string {
  return `arn:aws:s3:::${name}`;
}

export async function collectS3(client: S3Client): Promise<BucketSnapshot[]> {
  const names: string[] = [];
  for await (const page of paginateListBuckets({ client }, {})) {
    for (const b of page.Buckets ?? []) if (b.Name) names.push(b.Name);
  }
  return Promise.all(
    names.map(async (name) => ({
      name,
      notifications: await client.send(
        new GetBucketNotificationConfigurationCommand({ Bucket: name }),
      ),
    })),
  );
}

export function translateS3(buckets: readonly BucketSnapshot[]): Fragment {
  const fragment: Fragment = { nodes: [], edges: [] };
  for (const { name, notifications: n } of buckets) {
    const id = bucketArn(name);
    fragment.nodes.push({ id, kind: 'bucket', label: name, subtitle: 'Bucket S3', resource: id });
    const targets = [
      ...(n.QueueConfigurations ?? []).map((c) => c.QueueArn),
      ...(n.TopicConfigurations ?? []).map((c) => c.TopicArn),
      ...(n.LambdaFunctionConfigurations ?? []).map(
        (c) => c.LambdaFunctionArn && unqualifiedFunctionArn(c.LambdaFunctionArn),
      ),
    ];
    // `EventBridgeConfiguration` manda los eventos al bus por defecto: esa conexión ya la
    // describen las reglas del bus, que es lo que decide adónde van.
    for (const target of targets) if (target) fragment.edges.push(discoveredEdge(id, target));
  }
  return fragment;
}

export function s3Discoverer(client: S3Client): Discoverer {
  return { service: 'S3', run: async () => translateS3(await collectS3(client)) };
}
