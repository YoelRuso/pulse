// Cuerpos como los que entrega LocalStack, copiados de la arquitectura de ejemplo.
import { describe, expect, it } from 'vitest';
import { functionBaseArn, readEnvelope } from './envelope.js';
import { eventBody, snsBody, TOPIC } from './testBodies.js';

const FN = 'arn:aws:lambda:eu-south-2:123456789012:function:procesar';

describe('readEnvelope', () => {
  it('desenvuelve SNS y encuentra el identificador de correlación de la app', () => {
    const env = readEnvelope(snsBody('{"orderId":"1","correlationId":"corr-1"}'));
    expect(env.origins).toEqual([
      { service: 'sns', topicArn: TOPIC, messageId: 'sns-1', at: '2026-12-07T10:00:00.000Z' },
    ]);
    expect(env.payload).toEqual({ orderId: '1', correlationId: 'corr-1' });
    expect(env.correlationId).toBe('corr-1');
  });

  it('un evento de EventBridge publicado en SNS da los dos orígenes, del más antiguo al último', () => {
    const env = readEnvelope(snsBody(JSON.stringify(eventBody({ meta: { traceId: 't-9' } }))));
    expect(env.origins.map((o) => o.service)).toEqual(['events', 'sns']);
    expect(env.event).toBe('PedidoCreado');
    // Un nivel por debajo también vale.
    expect(env.correlationId).toBe('t-9');
  });

  it('el identificador también puede ir en un atributo del mensaje SNS', () => {
    const env = readEnvelope(
      snsBody('hola', { MessageAttributes: { correlationId: { Type: 'String', Value: 'c-7' } } }),
    );
    expect(env.payload).toBe('hola');
    expect(env.correlationId).toBe('c-7');
  });

  it('una notificación de S3 nombra su bucket con el mismo ARN que el nodo', () => {
    const env = readEnvelope(
      JSON.stringify({
        Records: [
          {
            eventSource: 'aws:s3',
            eventName: 'ObjectCreated:Put',
            eventTime: '2026-12-07T10:00:00.000Z',
            s3: { bucket: { name: 'recibos' }, object: { key: 'r/1.json', size: 10 } },
          },
        ],
      }),
    );
    expect(env.origins).toEqual([
      {
        service: 's3',
        bucketArn: 'arn:aws:s3:::recibos',
        event: 'ObjectCreated:Put',
        key: 'r/1.json',
        at: '2026-12-07T10:00:00.000Z',
      },
    ]);
    expect(env.event).toBe('ObjectCreated:Put');
  });

  it('un destino de Lambda dice qué función falló, sin alias ni versión', () => {
    const env = readEnvelope(
      JSON.stringify({
        version: '1.0',
        timestamp: '2026-12-07T10:00:01.000Z',
        requestContext: {
          requestId: 'req-1',
          functionArn: `${FN}:$LATEST`,
          condition: 'RetriesExhausted',
        },
        requestPayload: { correlationId: 'corr-2' },
      }),
    );
    expect(env.origins).toEqual([
      {
        service: 'lambda',
        functionArn: FN,
        failed: true,
        requestId: 'req-1',
        at: '2026-12-07T10:00:01.000Z',
      },
    ]);
    expect(env.correlationId).toBe('corr-2');
  });

  it('un cuerpo propio de la app no tiene orígenes; el tipo solo se busca arriba', () => {
    expect(readEnvelope('{"report":"nightly","data":{"type":"x"}}')).toEqual({
      origins: [],
      payload: { report: 'nightly', data: { type: 'x' } },
    });
    expect(readEnvelope('texto plano')).toEqual({ origins: [], payload: 'texto plano' });
  });

  it('no se deja llevar por sobres anidados sin fin', () => {
    let body = '{"correlationId":"dentro"}';
    for (let i = 0; i < 10; i += 1) body = snsBody(body);
    const env = readEnvelope(body);
    expect(env.origins).toHaveLength(4);
    expect(env.correlationId).toBeUndefined();
  });
});

describe('functionBaseArn', () => {
  it('quita el alias o la versión y deja igual lo demás', () => {
    expect(functionBaseArn(`${FN}:prod`)).toBe(FN);
    expect(functionBaseArn(FN)).toBe(FN);
    expect(functionBaseArn(TOPIC)).toBe(TOPIC);
  });
});
