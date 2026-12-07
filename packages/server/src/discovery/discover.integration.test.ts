// Descubrimiento contra la arquitectura de ejemplo de `infra/localstack` (ADR 0002). Se salta si
// LocalStack no está levantado (`pnpm infra:up`), como en la CI.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createClients } from './clients.js';
import { collectQueueStats, translateQueueStats } from '../live/queueStats.js';
import { createDiscoverers, discover } from './discover.js';

const config = loadConfig({});

async function localStackIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${config.endpoint}/_localstack/init/ready`, {
      signal: AbortSignal.timeout(1000),
    });
    const ready = (await res.json()) as { completed?: boolean };
    return res.ok && ready.completed === true;
  } catch {
    return false;
  }
}

const up = await localStackIsUp();

describe.runIf(up)('descubrimiento contra LocalStack', () => {
  it('encuentra la arquitectura de ejemplo', async () => {
    const { graph, issues } = await discover(createDiscoverers(createClients(config)));
    expect(issues).toEqual([]);

    const byLabel = new Map(graph.nodes.map((n) => [n.label, n]));
    const id = (label: string) => byLabel.get(label)?.id;
    expect(byLabel.get('demo-orders')?.kind).toBe('topic');
    expect(byLabel.get('demo-orders-dlq')?.dlq).toBe(true);
    expect(byLabel.get('demo-process-order')?.kind).toBe('lambda');
    expect(byLabel.get('demo-receipts')?.kind).toBe('bucket');
    expect(byLabel.get('default')?.kind).toBe('eventbus');
    expect(byLabel.get('demo-nightly-report')?.kind).toBe('schedule');

    const edges = graph.edges.map((e) => `${e.source} -> ${e.target}`);
    expect(edges).toEqual(
      expect.arrayContaining([
        `${id('demo-orders')} -> ${id('demo-orders-queue')}`,
        `${id('demo-orders')} -> ${id('demo-notifications-queue')}`,
        `${id('demo-orders-queue')} -> ${id('demo-orders-dlq')}`,
        `${id('demo-orders-queue')} -> ${id('demo-process-order')}`,
        `${id('demo-process-order')} -> ${id('demo-orders-dlq')}`,
        `${id('demo-receipts')} -> ${id('demo-notifications-queue')}`,
        `${id('default')} -> ${id('demo-orders')}`,
        `${id('demo-nightly-report')} -> ${id('demo-notifications-queue')}`,
      ]),
    );
  });

  it('lee los contadores de las colas con el mismo id que sus nodos', async () => {
    const clients = createClients(config);
    const { graph } = await discover(createDiscoverers(clients));
    const stats = translateQueueStats(await collectQueueStats(clients.sqs));
    const queues = graph.nodes.filter((n) => n.kind === 'queue').map((n) => n.id);
    expect(Object.keys(stats).sort()).toEqual(queues.sort());
    for (const s of Object.values(stats)) expect(s.visible).toBeGreaterThanOrEqual(0);
  });
});
