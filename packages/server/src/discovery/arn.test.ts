import { describe, expect, it } from 'vitest';
import { kindOfArn, parseArn, resourceName, unqualifiedFunctionArn } from './arn.js';

describe('parseArn', () => {
  it('separa las partes y respeta los `:` del recurso', () => {
    expect(parseArn('arn:aws:lambda:eu-west-1:123456789012:function:pagos:prod')).toEqual({
      service: 'lambda',
      region: 'eu-west-1',
      account: '123456789012',
      resource: 'function:pagos:prod',
    });
  });

  it.each(['', 'https://localhost:4566/000000000000/cola', 'arn:aws:sqs'])('rechaza %j', (v) => {
    expect(parseArn(v)).toBeNull();
  });
});

describe('resourceName', () => {
  it.each([
    ['arn:aws:sns:us-east-1:000000000000:pedidos', 'pedidos'],
    ['arn:aws:sqs:us-east-1:000000000000:pedidos.fifo', 'pedidos.fifo'],
    ['arn:aws:lambda:us-east-1:000000000000:function:procesar:3', 'procesar'],
    ['arn:aws:s3:::datos-crudos', 'datos-crudos'],
    ['arn:aws:events:us-east-1:000000000000:rule/bus/regla', 'regla'],
    ['arn:aws:dynamodb:us-east-1:000000000000:table/viajes/stream/2026-01-01', 'viajes'],
    ['no-es-un-arn', 'no-es-un-arn'],
  ])('%s → %s', (arn, name) => {
    expect(resourceName(arn)).toBe(name);
  });
});

describe('kindOfArn', () => {
  it.each([
    ['arn:aws:sns:us-east-1:1:t', 'topic'],
    ['arn:aws:sqs:us-east-1:1:q', 'queue'],
    ['arn:aws:lambda:us-east-1:1:function:f', 'lambda'],
    ['arn:aws:dynamodb:us-east-1:1:table/t', 'table'],
    ['arn:aws:dynamodb:us-east-1:1:table/t/stream/x', 'stream'],
    ['arn:aws:firehose:us-east-1:1:deliverystream/d', 'other'],
    ['https://ejemplo.local/webhook', 'other'],
  ])('%s → %s', (arn, kind) => {
    expect(kindOfArn(arn)).toBe(kind);
  });
});

describe('unqualifiedFunctionArn', () => {
  it('quita la versión o el alias', () => {
    expect(unqualifiedFunctionArn('arn:aws:lambda:us-east-1:1:function:f:prod')).toBe(
      'arn:aws:lambda:us-east-1:1:function:f',
    );
  });

  it('deja igual lo que ya no lleva calificador o no es una función', () => {
    expect(unqualifiedFunctionArn('arn:aws:lambda:us-east-1:1:function:f')).toBe(
      'arn:aws:lambda:us-east-1:1:function:f',
    );
    expect(unqualifiedFunctionArn('arn:aws:sqs:us-east-1:1:q')).toBe('arn:aws:sqs:us-east-1:1:q');
  });
});
