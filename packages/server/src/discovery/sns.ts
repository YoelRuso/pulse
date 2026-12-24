// Tópicos SNS y sus suscripciones: tópico → cola, Lambda o URL (docs/design.md, sección 3).
import {
  paginateListSubscriptions,
  paginateListTopics,
  type SNSClient,
  type Subscription,
} from '@aws-sdk/client-sns';
import type { GraphNode } from '@pulse/shared';
import { isSpyName } from '../spies/naming.js';
import { parseArn, resourceName, unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface SnsSnapshot {
  topicArns: string[];
  subscriptions: Subscription[];
}

export async function collectSns(client: SNSClient): Promise<SnsSnapshot> {
  const topicArns: string[] = [];
  for await (const page of paginateListTopics({ client }, {})) {
    for (const t of page.Topics ?? []) if (t.TopicArn) topicArns.push(t.TopicArn);
  }
  const subscriptions: Subscription[] = [];
  for await (const page of paginateListSubscriptions({ client }, {})) {
    subscriptions.push(...(page.Subscriptions ?? []));
  }
  return { topicArns, subscriptions };
}

/** Un endpoint HTTP no es un recurso de AWS: se pinta como la aplicación que recibe el aviso. */
function httpNode(url: string): GraphNode | null {
  try {
    const u = new URL(url);
    return { id: url, kind: 'app', label: u.host, subtitle: `HTTP ${u.pathname}`, resource: url };
  } catch {
    return null;
  }
}

export function translateSns({ topicArns, subscriptions }: SnsSnapshot): Fragment {
  const nodes: GraphNode[] = topicArns.map((arn) => ({
    id: arn,
    kind: 'topic',
    label: resourceName(arn),
    subtitle: arn.endsWith('.fifo') ? 'Tópico FIFO' : 'Tópico estándar',
    resource: arn,
  }));
  const fragment: Fragment = { nodes, edges: [] };

  for (const sub of subscriptions) {
    const { TopicArn: topic, Endpoint: endpoint, Protocol: protocol } = sub;
    if (!topic || !endpoint) continue;
    // La suscripción de una cola espía la crea Pulse: no es parte de la arquitectura del usuario.
    if (protocol === 'sqs' && isSpyName(endpoint)) continue;
    if (protocol === 'http' || protocol === 'https') {
      const node = httpNode(endpoint);
      if (!node) continue;
      fragment.nodes.push(node);
      fragment.edges.push(discoveredEdge(topic, node.id));
    } else if (parseArn(endpoint)) {
      // sqs, lambda, firehose…: el endpoint es el ARN del destino.
      fragment.edges.push(discoveredEdge(topic, unqualifiedFunctionArn(endpoint)));
    }
    // email, sms o una app móvil no son parte de la arquitectura local: no se pintan.
  }
  return fragment;
}

export function snsDiscoverer(client: SNSClient): Discoverer {
  return { service: 'SNS', run: async () => translateSns(await collectSns(client)) };
}
