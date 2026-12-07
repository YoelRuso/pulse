// Recorrido en vivo contra la arquitectura de ejemplo de `infra/localstack` (ADR 0010). Se salta
// si LocalStack no está levantado (`pnpm infra:up`), como en la CI.
import { PublishCommand } from '@aws-sdk/client-sns';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createClients } from '../discovery/clients.js';
import { createDiscoverers, discover } from '../discovery/discover.js';
import { collectPeek, translatePeek } from './peek.js';
import { Tracer } from './tracer.js';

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

describe.runIf(up)('recorrido en vivo contra LocalStack', () => {
  it('ve un pedido publicado en SNS llegar a la cola de avisos, sin consumirlo', async () => {
    const clients = createClients(config);
    const { graph } = await discover(createDiscoverers(clients));
    const topic = graph.nodes.find((n) => n.label === 'demo-orders')!.id;
    const notifications = graph.nodes.find((n) => n.label === 'demo-notifications-queue')!.id;

    const peek = async () => translatePeek(await collectPeek(clients.sqs, config.endpoint));
    const tracer = new Tracer();
    tracer.ingest(await peek(), graph);

    const correlationId = `corr-pulse-it-${Date.now()}`;
    await clients.sns.send(
      new PublishCommand({
        TopicArn: topic,
        Message: JSON.stringify({ orderId: 'it', correlationId, fail: false }),
      }),
    );

    let execution = null;
    for (let i = 0; i < 40 && !execution; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      execution = tracer.ingest(await peek(), graph).find((e) => e.id === correlationId) ?? null;
    }
    expect(execution?.hops).toContainEqual(
      expect.objectContaining({ from: topic, to: notifications, evidence: 'observed' }),
    );

    // Mirar no es recibir: el mensaje sigue sin ninguna recepción.
    const again = (await peek()).filter((m) => m.body.includes(correlationId));
    expect(again.length).toBeGreaterThan(0);
    for (const m of again.filter((m) => m.queue === notifications)) {
      expect(m.receiveCount).toBe(0);
    }
    // Con LocalStack ocupado (Lambdas en frío) el mensaje puede tardar unos segundos.
  }, 15_000);
});
