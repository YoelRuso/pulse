// Envío contra la arquitectura de ejemplo de `infra/localstack`. Se salta si LocalStack no está
// levantado, como en la CI. Envía a `demo-notifications-queue`, que nadie consume: así se ve que
// el mensaje llega sin disparar nada más de la demo.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createClients } from '../discovery/clients.js';
import { collectSqs } from '../discovery/sqs.js';
import { collectQueueStats, translateQueueStats } from '../live/queueStats.js';
import { awsSendPorts, sendMessage, TargetNotFoundError } from './send.js';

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

describe.runIf(up)('envío contra LocalStack', () => {
  const clients = createClients(config);
  const ports = awsSendPorts(clients);

  it('un mensaje enviado a una cola sube su contador', async () => {
    const queues = await collectSqs(clients.sqs, ['QueueArn']);
    const arn = queues
      .map((q) => q.attributes.QueueArn)
      .find((a) => a?.endsWith(':demo-notifications-queue'));
    expect(arn).toBeDefined();
    const visible = async () =>
      translateQueueStats(await collectQueueStats(clients.sqs))[arn!]?.visible ?? 0;

    const before = await visible();
    const { messageId } = await sendMessage(ports, {
      action: 'sqs-send',
      target: arn!,
      body: '{"prueba":"pulse"}',
    });
    expect(messageId).not.toBe('');
    expect(await visible()).toBe(before + 1);
  });

  it('encuentra el tópico de la demo y no envía a uno que no existe', async () => {
    const topic = `arn:aws:sns:${config.region}:000000000000:demo-orders`;
    expect(await ports.topicExists(topic)).toBe(true);
    await expect(
      sendMessage(ports, { action: 'sns-publish', target: `${topic}-no-existe`, body: 'x' }),
    ).rejects.toBeInstanceOf(TargetNotFoundError);
  });
});
