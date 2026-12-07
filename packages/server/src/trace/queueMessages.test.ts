import { MAX_MESSAGE_BODY, MAX_QUEUE_MESSAGES, QueueMessages } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import type { PeekedMessage } from './peek.js';
import { toQueueMessages } from './queueMessages.js';

const QUEUE = 'arn:aws:sqs:eu-west-3:111111111111:pedidos';

const message = (n: number, over: Partial<PeekedMessage> = {}): PeekedMessage => ({
  queue: QUEUE,
  messageId: `m${n}`,
  body: `cuerpo ${n}`,
  sentAt: new Date(Date.UTC(2026, 11, 7, 10, 0, n)).toISOString(),
  receiveCount: 0,
  ...over,
});

describe('toQueueMessages', () => {
  it('sin mensajes devuelve la lista vacía y total 0', () => {
    expect(toQueueMessages(QUEUE, [])).toEqual({ queue: QUEUE, messages: [], total: 0 });
  });

  it('ordena de más reciente a más antiguo por sentAt, sin tocar la entrada', () => {
    const input = [message(2), message(5), message(1)];
    const out = toQueueMessages(QUEUE, input);
    expect(out.messages.map((m) => m.messageId)).toEqual(['m5', 'm2', 'm1']);
    expect(input.map((m) => m.messageId)).toEqual(['m2', 'm5', 'm1']);
  });

  it('corta en MAX_QUEUE_MESSAGES y total cuenta todos', () => {
    const input = Array.from({ length: MAX_QUEUE_MESSAGES + 7 }, (_, i) => message(i));
    const out = toQueueMessages(QUEUE, input);
    expect(out.messages).toHaveLength(MAX_QUEUE_MESSAGES);
    expect(out.total).toBe(MAX_QUEUE_MESSAGES + 7);
    // Se quedan los más recientes.
    expect(out.messages[0]?.messageId).toBe(`m${MAX_QUEUE_MESSAGES + 6}`);
  });

  it('recorta el cuerpo largo y lo marca como truncated', () => {
    const body = 'x'.repeat(MAX_MESSAGE_BODY + 100);
    const [first] = toQueueMessages(QUEUE, [message(1, { body })]).messages;
    expect(first?.body).toHaveLength(MAX_MESSAGE_BODY);
    expect(first?.truncated).toBe(true);
  });

  it('un cuerpo justo en el límite no se recorta y no lleva la clave truncated', () => {
    const body = 'y'.repeat(MAX_MESSAGE_BODY);
    const [first] = toQueueMessages(QUEUE, [message(1, { body })]).messages;
    expect(first?.body).toBe(body);
    expect(first).not.toHaveProperty('truncated');
  });

  it('conserva deadLetterSource solo si existe', () => {
    const source = 'arn:aws:sqs:eu-west-3:111111111111:origen';
    const out = toQueueMessages(QUEUE, [
      message(2, { deadLetterSource: source }),
      message(1),
      message(0, { deadLetterSource: '' }),
    ]);
    expect(out.messages[0]?.deadLetterSource).toBe(source);
    expect(out.messages[1]).not.toHaveProperty('deadLetterSource');
    expect(out.messages[2]).not.toHaveProperty('deadLetterSource');
  });

  it('el resultado valida con el esquema QueueMessages', () => {
    const out = toQueueMessages(QUEUE, [
      message(1, { body: 'z'.repeat(MAX_MESSAGE_BODY + 1), receiveCount: 3 }),
      message(2, { deadLetterSource: 'arn:aws:sqs:eu-west-3:111111111111:origen' }),
    ]);
    expect(QueueMessages.safeParse(out).success).toBe(true);
  });
});
