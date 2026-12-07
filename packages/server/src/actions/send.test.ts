import type { SendRequest } from '@pulse/shared';
import { describe, expect, it, vi } from 'vitest';
import { sendMessage, TargetNotFoundError, type SendPorts } from './send.js';

const TOPIC = 'arn:aws:sns:us-east-1:000000000000:pedidos';
const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos-cola';
const QUEUE_URL = 'http://localhost:4566/000000000000/pedidos-cola';

function fakePorts(): SendPorts {
  return {
    topicExists: vi.fn(async (arn: string) => arn === TOPIC || arn === `${TOPIC}.fifo`),
    queueUrl: vi.fn(async (arn: string) => (arn === QUEUE ? QUEUE_URL : null)),
    publish: vi.fn(async () => 'm-sns'),
    enqueue: vi.fn(async () => 'm-sqs'),
  };
}

describe('sendMessage', () => {
  it('publica en un tópico que existe', async () => {
    const ports = fakePorts();
    const req: SendRequest = { action: 'sns-publish', target: TOPIC, body: '{"a":1}' };
    await expect(sendMessage(ports, req)).resolves.toEqual({ messageId: 'm-sns' });
    expect(ports.publish).toHaveBeenCalledWith(TOPIC, { body: '{"a":1}' });
  });

  it('envía a la URL de la cola que tiene ese ARN', async () => {
    const ports = fakePorts();
    await sendMessage(ports, { action: 'sqs-send', target: QUEUE, body: 'hola' });
    expect(ports.enqueue).toHaveBeenCalledWith(QUEUE_URL, { body: 'hola' });
  });

  it('no envía nada a un destino que no existe', async () => {
    const ports = fakePorts();
    await expect(
      sendMessage(ports, { action: 'sqs-send', target: `${QUEUE}-otra`, body: 'x' }),
    ).rejects.toBeInstanceOf(TargetNotFoundError);
    await expect(
      sendMessage(ports, { action: 'sns-publish', target: QUEUE, body: 'x' }),
    ).rejects.toBeInstanceOf(TargetNotFoundError);
    expect(ports.enqueue).not.toHaveBeenCalled();
    expect(ports.publish).not.toHaveBeenCalled();
  });

  it('en FIFO pasa el grupo y una deduplicación nueva por envío', async () => {
    const ports = fakePorts();
    await sendMessage(
      ports,
      { action: 'sns-publish', target: `${TOPIC}.fifo`, body: 'x', groupId: 'g' },
      () => 'dedup-1',
    );
    expect(ports.publish).toHaveBeenCalledWith(`${TOPIC}.fifo`, {
      body: 'x',
      groupId: 'g',
      deduplicationId: 'dedup-1',
    });
  });
});
