// Cuerpos como los que entrega LocalStack, copiados de la arquitectura de ejemplo.
import { describe, expect, it } from 'vitest';
import { findCorrelationId, functionBaseArn, readEnvelope, readPath } from './envelope.js';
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

describe('readPath', () => {
  it('sigue los nombres hasta el valor', () => {
    expect(readPath({ meta: { traceId: 'T-1' } }, ['meta', 'traceId'])).toBe('T-1');
  });

  it('un número se devuelve como texto', () => {
    expect(readPath({ a: { n: 42 } }, ['a', 'n'])).toBe('42');
  });

  it('una ruta que no existe, un valor vacío o que no es texto da undefined', () => {
    expect(readPath({ meta: {} }, ['meta', 'traceId'])).toBeUndefined();
    expect(readPath({ meta: { traceId: '' } }, ['meta', 'traceId'])).toBeUndefined();
    expect(readPath({ meta: { traceId: { x: 1 } } }, ['meta', 'traceId'])).toBeUndefined();
    expect(readPath('texto', ['a'])).toBeUndefined();
    expect(readPath(null, ['a'])).toBeUndefined();
  });

  it('no lee propiedades heredadas', () => {
    expect(readPath({}, ['toString'])).toBeUndefined();
    expect(readPath({ a: {} }, ['a', 'constructor'])).toBeUndefined();
  });
});

describe('findCorrelationId con ruta del proyecto', () => {
  it('la ruta gana a los nombres habituales', () => {
    const value = { correlationId: 'habitual', meta: { traceId: 'del-proyecto' } };
    expect(findCorrelationId(value, ['meta', 'traceId'])).toBe('del-proyecto');
    expect(findCorrelationId(value)).toBe('habitual');
  });

  it('si la ruta no existe se cae a los nombres habituales', () => {
    expect(findCorrelationId({ correlationId: 'habitual' }, ['meta', 'traceId'])).toBe('habitual');
  });
});

describe('readEnvelope con ruta del proyecto', () => {
  it('la ruta se aplica al contenido desenvuelto de un sobre SNS', () => {
    const env = readEnvelope(snsBody('{"correlationId":"habitual","meta":{"traceId":"ruta-1"}}'), [
      'meta',
      'traceId',
    ]);
    expect(env.correlationId).toBe('ruta-1');
  });

  it('gana al atributo de mensaje de SNS', () => {
    const env = readEnvelope(
      snsBody('{"pedido":{"ref":"R-5"}}', {
        MessageAttributes: { correlationId: { Type: 'String', Value: 'atributo' } },
      }),
      ['pedido', 'ref'],
    );
    expect(env.correlationId).toBe('R-5');
  });

  it('si la ruta no existe sigue valiendo el atributo o los nombres habituales', () => {
    const attr = readEnvelope(
      snsBody('hola', {
        MessageAttributes: { correlationId: { Type: 'String', Value: 'atributo' } },
      }),
      ['meta', 'traceId'],
    );
    expect(attr.correlationId).toBe('atributo');
    const plain = readEnvelope('{"correlationId":"c-2"}', ['meta', 'traceId']);
    expect(plain.correlationId).toBe('c-2');
  });

  it('en un cuerpo plano, la ruta gana a los nombres habituales', () => {
    const env = readEnvelope('{"correlationId":"a","x":{"id":"b"}}', ['x', 'id']);
    expect(env.correlationId).toBe('b');
  });

  it('sin ruta el comportamiento no cambia', () => {
    expect(readEnvelope('{"correlationId":"a"}').correlationId).toBe('a');
  });
});
