// Ejecuta todos los descubridores, une lo que devuelven y anota lo que falla. Funciona igual se
// haya creado la arquitectura como se haya creado (scripts, Terraform, CDK…): solo mira lo que
// existe en LocalStack (ADR 0006).
import type { DiscoveryIssue, GraphEdge, GraphNode, Topology } from '@pulse/shared';
import { kindOfArn, resourceName } from './arn.js';
import type { AwsClients } from './clients.js';
import { assignDomains, type Tags } from './domains.js';
import { eventBridgeDiscoverer } from './eventbridge.js';
import type { Discoverer, Fragment } from './fragment.js';
import { lambdaDiscoverer } from './lambda.js';
import { s3Discoverer } from './s3.js';
import { schedulerDiscoverer } from './scheduler.js';
import { snsDiscoverer } from './sns.js';
import { sqsDiscoverer } from './sqs.js';
import type { TagReader } from './tags.js';

/** Los servicios que se saben descubrir. Añadir uno es añadir su descubridor a esta lista. */
export function createDiscoverers(clients: AwsClients): Discoverer[] {
  return [
    snsDiscoverer(clients.sns),
    sqsDiscoverer(clients.sqs),
    lambdaDiscoverer(clients.lambda),
    s3Discoverer(clients.s3),
    eventBridgeDiscoverer(clients.events),
    schedulerDiscoverer(clients.scheduler),
  ];
}

/** LocalStack no responde: no hay nada que enseñar, ni siquiera un grafo a medias. */
export class LocalStackUnreachableError extends Error {
  constructor(cause: unknown) {
    super('No se puede conectar con LocalStack', { cause });
    this.name = 'LocalStackUnreachableError';
  }
}

/**
 * Error del AWS SDK sin respuesta HTTP: no se llegó a hablar con LocalStack (conexión rechazada,
 * tiempo agotado). El SDK pone `$metadata` en todos sus errores, con `httpStatusCode` solo si el
 * servicio contestó. Un error sin `$metadata` no viene del SDK (un fallo de Pulse) y no cuenta.
 */
export function isNetworkError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('$metadata' in error)) return false;
  const meta = (error as { $metadata?: { httpStatusCode?: number } }).$metadata;
  return meta?.httpStatusCode === undefined;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Un destino que ningún descubridor conoce (otro servicio, otra región): nodo con lo que se sabe. */
function placeholder(id: string): GraphNode {
  return { id, kind: kindOfArn(id), label: resourceName(id), resource: id };
}

export function mergeFragments(fragments: readonly Fragment[]): Fragment {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  for (const f of fragments) {
    for (const n of f.nodes) {
      const prev = nodes.get(n.id);
      // Si dos servicios aportan el mismo recurso, se queda con lo que diga cada uno.
      nodes.set(n.id, prev ? { ...prev, ...n, ...(prev.dlq || n.dlq ? { dlq: true } : {}) } : n);
    }
    for (const e of f.edges) edges.set(e.id, e);
  }
  for (const e of edges.values()) {
    for (const end of [e.source, e.target]) if (!nodes.has(end)) nodes.set(end, placeholder(end));
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

export async function discover(
  discoverers: readonly Discoverer[],
  now: () => Date = () => new Date(),
  /** Etiquetas de los recursos, para su dominio. Sin ellas, el dominio sale del nombre. */
  readTags?: TagReader,
): Promise<Topology> {
  const results = await Promise.allSettled(discoverers.map((d) => d.run()));

  const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (discoverers.length > 0 && failures.length === discoverers.length) {
    if (failures.every(isNetworkError)) throw new LocalStackUnreachableError(failures[0]);
  }

  const fragments: Fragment[] = [];
  const issues: DiscoveryIssue[] = [];
  results.forEach((r, i) => {
    const service = discoverers[i]?.service ?? '?';
    if (r.status === 'fulfilled') fragments.push(r.value);
    else issues.push({ service, message: message(r.reason) });
  });

  const merged = mergeFragments(fragments);
  const tags: Map<string, Tags> = readTags
    ? await readTags(merged.nodes).catch(() => new Map<string, Tags>())
    : new Map<string, Tags>();
  const graph = { ...merged, nodes: assignDomains(merged.nodes, tags, merged.edges) };
  return { graph, issues, discoveredAt: now().toISOString() };
}
