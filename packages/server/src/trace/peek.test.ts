import { describe, expect, it } from 'vitest';
import { LocalStackUnreachableError } from '../discovery/discover.js';
import { PeekUnavailableError, peekQueue, translatePeek } from './peek.js';

const NOW = new Date('2026-12-07T12:00:00.000Z');

const ENDPOINT = 'http://localhost:4599';
const QUEUE_URL = 'http://sqs.eu-west-3.localhost:4599/111111111111/pedidos';

const json = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

const withMessage = (message: unknown) => ({
  ReceiveMessageResponse: { ReceiveMessageResult: { Message: message } },
});

describe('peekQueue', () => {
  it('arma la URL con la cola, ShowInvisible y ShowDelayed y no sigue redirecciones', async () => {
    const seen: string[] = [];
    let redirect: string | undefined;
    const fetchFn = (async (url: string, init?: RequestInit) => {
      seen.push(url);
      redirect = init?.redirect;
      return json(200, withMessage(null));
    }) as unknown as typeof fetch;
    await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn);
    const url = new URL(seen[0] ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(`${ENDPOINT}/_aws/sqs/messages`);
    expect(url.searchParams.get('QueueUrl')).toBe(QUEUE_URL);
    expect(url.searchParams.get('ShowInvisible')).toBe('true');
    expect(url.searchParams.get('ShowDelayed')).toBe('true');
    expect(redirect).toBe('manual');
  });

  it('un mensaje suelto (objeto) llega como lista de uno', async () => {
    const fetchFn = (async () =>
      json(200, withMessage({ MessageId: 'a', Body: 'hola' }))) as unknown as typeof fetch;
    const peek = await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn);
    expect(peek).toEqual({ queue: 'q', messages: [{ MessageId: 'a', Body: 'hola' }] });
  });

  it('varios mensajes (lista) se conservan en orden', async () => {
    const fetchFn = (async () =>
      json(
        200,
        withMessage([
          { MessageId: 'a', Body: '1' },
          { MessageId: 'b', Body: '2' },
        ]),
      )) as unknown as typeof fetch;
    const peek = await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn);
    expect(peek.messages.map((m) => m.MessageId)).toEqual(['a', 'b']);
  });

  it('una respuesta sin mensajes da una lista vacía', async () => {
    for (const body of [
      withMessage(null),
      withMessage(undefined),
      { ReceiveMessageResponse: { ReceiveMessageResult: null } },
      { ReceiveMessageResponse: {} },
    ]) {
      const fetchFn = (async () => json(200, body)) as unknown as typeof fetch;
      expect((await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn)).messages).toEqual([]);
    }
  });

  it('un 400 NonExistentQueue es una cola borrada: no hay mensajes', async () => {
    const fetchFn = (async () =>
      json(400, {
        __type: 'AWS.SimpleQueueService.NonExistentQueue',
      })) as unknown as typeof fetch;
    expect(await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn)).toEqual({
      queue: 'q',
      messages: [],
    });
  });

  it('otro 400 o un 500 es PeekUnavailableError con el estado', async () => {
    const bad = (async () => json(400, 'petición rara')) as unknown as typeof fetch;
    await expect(peekQueue(ENDPOINT, QUEUE_URL, 'q', bad)).rejects.toBeInstanceOf(
      PeekUnavailableError,
    );
    const broken = (async () => json(500, 'boom')) as unknown as typeof fetch;
    const error = await peekQueue(ENDPOINT, QUEUE_URL, 'q', broken).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PeekUnavailableError);
    expect((error as Error).message).toContain('500');
  });

  it('una respuesta 200 que no se entiende es PeekUnavailableError', async () => {
    const fetchFn = (async () => json(200, { otra: 'cosa' })) as unknown as typeof fetch;
    await expect(peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn)).rejects.toBeInstanceOf(
      PeekUnavailableError,
    );
  });

  it('si el fetch lanza, LocalStack no está: LocalStackUnreachableError', async () => {
    const fetchFn = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn)).rejects.toBeInstanceOf(
      LocalStackUnreachableError,
    );
  });

  it('un TimeoutError es un error normal: tardar no es estar caído', async () => {
    const fetchFn = (async () => {
      throw new DOMException('timeout', 'TimeoutError');
    }) as unknown as typeof fetch;
    const error = await peekQueue(ENDPOINT, QUEUE_URL, 'q', fetchFn).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(LocalStackUnreachableError);
    expect(error).not.toBeInstanceOf(PeekUnavailableError);
  });
});

describe('translatePeek', () => {
  it('lee los atributos, también cuando LocalStack da uno solo como objeto', () => {
    const out = translatePeek(
      [
        {
          queue: 'dlq',
          messages: [
            {
              MessageId: 'm1',
              Body: '{}',
              Attribute: [
                { Name: 'SentTimestamp', Value: '1796660743096' },
                { Name: 'ApproximateReceiveCount', Value: '3' },
                { Name: 'DeadLetterQueueSourceArn', Value: 'arn:aws:sqs:us-east-1:0:q' },
              ],
            },
            { MessageId: 'm2', Body: 'x', Attribute: { Name: 'SentTimestamp', Value: 'nada' } },
          ],
        },
      ],
      NOW,
    );
    expect(out).toEqual([
      {
        queue: 'dlq',
        messageId: 'm1',
        body: '{}',
        sentAt: new Date(1796660743096).toISOString(),
        receiveCount: 3,
        deadLetterSource: 'arn:aws:sqs:us-east-1:0:q',
      },
      // Lo que no se entiende no se inventa: hora de la lectura y ninguna recepción.
      { queue: 'dlq', messageId: 'm2', body: 'x', sentAt: NOW.toISOString(), receiveCount: 0 },
    ]);
  });
});
