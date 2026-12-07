import { describe, expect, it } from 'vitest';
import { fetchQueueMessages } from './queueMessagesClient.js';

const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

const QUEUE_ID = 'arn:aws:sqs:ap-south-1:444444444444:envios';

describe('queueMessagesClient', () => {
  it('pide /api/queues/messages con el id codificado', async () => {
    let seen = '';
    const fetchFn = (async (url: string) => {
      seen = url;
      return new Response(JSON.stringify({ queue: QUEUE_ID, messages: [], total: 0 }));
    }) as unknown as typeof fetch;
    await fetchQueueMessages(QUEUE_ID, fetchFn);
    expect(seen).toBe(`/api/queues/messages?id=${encodeURIComponent(QUEUE_ID)}`);
    expect(seen).not.toContain(`id=${QUEUE_ID}`);
  });

  it('devuelve la respuesta validada', async () => {
    const body = {
      queue: QUEUE_ID,
      messages: [
        { messageId: 'm1', body: '{}', sentAt: '2026-12-07T10:00:00.000Z', receiveCount: 2 },
      ],
      total: 1,
    };
    expect(await fetchQueueMessages(QUEUE_ID, reply(200, body))).toEqual(body);
  });

  it('un error del backend llega con su mensaje', async () => {
    await expect(
      fetchQueueMessages(QUEUE_ID, reply(404, { error: 'Esa cola no está' })),
    ).rejects.toThrow('Esa cola no está');
  });

  it('una respuesta que no valida es un Error', async () => {
    await expect(
      fetchQueueMessages(QUEUE_ID, reply(200, { queue: QUEUE_ID, messages: 'no', total: 0 })),
    ).rejects.toThrow('no se entiende');
  });
});
