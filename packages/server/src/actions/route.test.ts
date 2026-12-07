// `POST /api/actions/send` sin LocalStack: el envío se sustituye y se comprueba qué le llega.
import type { SendRequest } from '@pulse/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { TargetNotFoundError } from './send.js';

const config = {
  endpoint: 'http://localhost:4566',
  region: 'us-east-1',
  port: 0,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
};
const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos-cola';
const ORIGIN = 'http://localhost:5173';

let app: ReturnType<typeof buildApp> | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

function start(send: (request: SendRequest) => Promise<{ messageId: string }>) {
  const sent: SendRequest[] = [];
  app = buildApp(config, {
    logLevel: 'silent',
    send: async (_connection, request) => {
      sent.push(request);
      return send(request);
    },
  });
  return { app, sent };
}

const post = (body: unknown, origin = ORIGIN) =>
  app!.inject({
    method: 'POST',
    url: '/api/actions/send',
    headers: { origin, 'content-type': 'application/json' },
    payload: JSON.stringify(body),
  });

describe('POST /api/actions/send', () => {
  it('envía y devuelve el id del mensaje', async () => {
    const { sent } = start(async () => ({ messageId: 'm-1' }));
    const res = await post({ action: 'sqs-send', target: QUEUE, body: '{"pedido":1}' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ messageId: 'm-1' });
    expect(sent).toEqual([{ action: 'sqs-send', target: QUEUE, body: '{"pedido":1}' }]);
  });

  it('rechaza un envío desde otro origen sin llegar a enviar (CSRF)', async () => {
    const { sent } = start(async () => ({ messageId: 'm-1' }));
    const res = await post(
      { action: 'sqs-send', target: QUEUE, body: 'x' },
      'https://evil.example',
    );
    expect(res.statusCode).toBe(403);
    expect(sent).toEqual([]);
  });

  it('rechaza un cuerpo no válido y explica por qué', async () => {
    const { sent } = start(async () => ({ messageId: 'm-1' }));
    const res = await post({ action: 'sqs-send', target: `${QUEUE}.fifo`, body: 'x' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('grupo');
    expect(sent).toEqual([]);
  });

  it('no acepta un formulario: solo JSON', async () => {
    start(async () => ({ messageId: 'm-1' }));
    const res = await app!.inject({
      method: 'POST',
      url: '/api/actions/send',
      headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'action=sqs-send',
    });
    expect(res.statusCode).toBe(415);
  });

  it('un destino que no existe da 404', async () => {
    start(async () => {
      throw new TargetNotFoundError();
    });
    const res = await post({ action: 'sqs-send', target: QUEUE, body: 'x' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toContain('no existe');
  });

  it('LocalStack caído da 503, y un rechazo de LocalStack da 400 con su nombre', async () => {
    let error: unknown = Object.assign(new Error('ECONNREFUSED'), { $metadata: {} });
    start(async () => {
      throw error;
    });
    expect((await post({ action: 'sqs-send', target: QUEUE, body: 'x' })).statusCode).toBe(503);

    error = Object.assign(new Error('detalles internos'), {
      name: 'InvalidMessageContents',
      $metadata: { httpStatusCode: 400 },
    });
    const res = await post({ action: 'sqs-send', target: QUEUE, body: 'x' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('LocalStack ha rechazado el mensaje (InvalidMessageContents)');
  });

  it('un envío cada vez: el segundo mientras dura el primero da 409', async () => {
    let finish: () => void = () => undefined;
    start(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ messageId: 'm-1' });
        }),
    );
    const first = post({ action: 'sqs-send', target: QUEUE, body: 'x' });
    await new Promise((r) => setTimeout(r, 10));
    expect((await post({ action: 'sqs-send', target: QUEUE, body: 'y' })).statusCode).toBe(409);
    finish();
    expect((await first).statusCode).toBe(200);
  });
});
