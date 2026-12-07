import type { ActionRequest } from '@pulse/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_OUTPUT_CHARS,
  payloadOf,
  runAction,
  TargetNotFoundError,
  type ActionPorts,
} from './run.js';

const TOPIC = 'arn:aws:sns:us-east-1:000000000000:pedidos';
const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos-cola';
const QUEUE_URL = 'http://localhost:4566/000000000000/pedidos-cola';
const FUNCTION = 'arn:aws:lambda:us-east-1:000000000000:function:procesar';
const BUS = 'arn:aws:events:us-east-1:000000000000:event-bus/default';
const BUCKET = 'arn:aws:s3:::recibos';

function fakePorts(overrides: Partial<ActionPorts> = {}): ActionPorts {
  return {
    topicExists: vi.fn(async (arn: string) => arn === TOPIC || arn === `${TOPIC}.fifo`),
    queueUrl: vi.fn(async (arn: string) => (arn === QUEUE ? QUEUE_URL : null)),
    functionExists: vi.fn(async (arn: string) => arn === FUNCTION),
    busExists: vi.fn(async (arn: string) => arn === BUS),
    bucketName: vi.fn(async (arn: string) => (arn === BUCKET ? 'recibos' : null)),
    publish: vi.fn(async () => 'm-sns'),
    enqueue: vi.fn(async () => 'm-sqs'),
    invoke: vi.fn(async () => ({ requestId: 'req-1', payload: '{"ok":true}', logs: 'START' })),
    putEvent: vi.fn(async () => 'ev-1'),
    putObject: vi.fn(async () => '"etag"'),
    ...overrides,
  };
}

describe('runAction', () => {
  it('publica en un tópico que existe', async () => {
    const ports = fakePorts();
    const req: ActionRequest = { action: 'sns-publish', target: TOPIC, body: '{"a":1}' };
    await expect(runAction(ports, req)).resolves.toEqual({ id: 'm-sns' });
    expect(ports.publish).toHaveBeenCalledWith(TOPIC, { body: '{"a":1}' });
  });

  it('envía a la URL de la cola que tiene ese ARN', async () => {
    const ports = fakePorts();
    await runAction(ports, { action: 'sqs-send', target: QUEUE, body: 'hola' });
    expect(ports.enqueue).toHaveBeenCalledWith(QUEUE_URL, { body: 'hola' });
  });

  it('en FIFO pasa el grupo y una deduplicación nueva por envío', async () => {
    const ports = fakePorts();
    await runAction(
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

  it('invoca una Lambda y devuelve su respuesta y su log; si falla lo marca', async () => {
    const ports = fakePorts();
    const req: ActionRequest = { action: 'lambda-invoke', target: FUNCTION, payload: '{}' };
    await expect(runAction(ports, req)).resolves.toEqual({
      id: 'req-1',
      output: '{"ok":true}',
      logs: 'START',
    });
    const failing = fakePorts({
      invoke: async () => ({
        requestId: 'r',
        payload: '{"errorMessage":"x"}',
        functionError: 'Unhandled',
      }),
    });
    await expect(runAction(failing, req)).resolves.toMatchObject({ failed: true });
  });

  it('recorta una respuesta enorme', async () => {
    const ports = fakePorts({
      invoke: async () => ({ requestId: 'r', payload: 'x'.repeat(MAX_OUTPUT_CHARS + 10) }),
    });
    const { output } = await runAction(ports, {
      action: 'lambda-invoke',
      target: FUNCTION,
      payload: '{}',
    });
    expect(output?.endsWith('(recortado)')).toBe(true);
  });

  it('pone un evento en el bus y sube un objeto al bucket por su nombre', async () => {
    const ports = fakePorts();
    const event: ActionRequest = {
      action: 'events-put',
      target: BUS,
      source: 'demo.orders',
      detailType: 'Pedido',
      detail: '{"id":1}',
    };
    await expect(runAction(ports, event)).resolves.toEqual({ id: 'ev-1' });
    expect(ports.putEvent).toHaveBeenCalledWith(BUS, {
      source: 'demo.orders',
      detailType: 'Pedido',
      detail: '{"id":1}',
    });
    const object: ActionRequest = {
      action: 's3-put',
      target: BUCKET,
      key: 'a.json',
      body: '{}',
      contentType: 'application/json',
    };
    await expect(runAction(ports, object)).resolves.toEqual({ id: '"etag"' });
    expect(ports.putObject).toHaveBeenCalledWith('recibos', {
      key: 'a.json',
      body: '{}',
      contentType: 'application/json',
    });
  });

  it('no hace nada sobre un destino que no existe', async () => {
    const ports = fakePorts();
    const missing: ActionRequest[] = [
      { action: 'sqs-send', target: `${QUEUE}-otra`, body: 'x' },
      { action: 'sns-publish', target: QUEUE, body: 'x' },
      { action: 'lambda-invoke', target: `${FUNCTION}-otra`, payload: '{}' },
      { action: 'events-put', target: `${BUS}-otro`, source: 's', detailType: 'd', detail: '{}' },
      {
        action: 's3-put',
        target: `${BUCKET}-otro`,
        key: 'k',
        body: 'b',
        contentType: 'text/plain',
      },
    ];
    for (const req of missing) {
      await expect(runAction(ports, req)).rejects.toBeInstanceOf(TargetNotFoundError);
    }
    for (const act of ['publish', 'enqueue', 'invoke', 'putEvent', 'putObject'] as const) {
      expect(ports[act]).not.toHaveBeenCalled();
    }
  });

  it('el log anota el tamaño del texto principal de cada acción', () => {
    expect(payloadOf({ action: 'lambda-invoke', target: FUNCTION, payload: '{"a":1}' })).toBe(
      '{"a":1}',
    );
    expect(
      payloadOf({ action: 'events-put', target: BUS, source: 's', detailType: 'd', detail: '{}' }),
    ).toBe('{}');
  });
});
