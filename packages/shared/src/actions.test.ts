import { describe, expect, it } from 'vitest';
import { ActionRequest, MAX_MESSAGE_BYTES, messageBytes } from './actions.js';

const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos';

describe('messageBytes', () => {
  it('cuenta bytes UTF-8, también con un sustituto suelto (como TextEncoder, 3 bytes)', () => {
    const cases: [string, number][] = [
      ['', 0],
      ['abc', 3],
      ['ñandú', 7],
      ['€', 3],
      ['🚀 envío', 11],
      [String.fromCharCode(0xd800), 3],
    ];
    for (const [text, bytes] of cases) expect(messageBytes(text)).toBe(bytes);
  });
});

describe('ActionRequest', () => {
  it('acepta un envío a una cola estándar', () => {
    expect(ActionRequest.safeParse({ action: 'sqs-send', target: QUEUE, body: '{}' }).success).toBe(
      true,
    );
  });

  it('rechaza un mensaje vacío o que pasa de 256 KiB, contando bytes y no caracteres', () => {
    const base = { action: 'sqs-send', target: QUEUE };
    expect(ActionRequest.safeParse({ ...base, body: '' }).success).toBe(false);
    expect(ActionRequest.safeParse({ ...base, body: 'a'.repeat(MAX_MESSAGE_BYTES) }).success).toBe(
      true,
    );
    // «ñ» ocupa 2 bytes: la mitad más uno ya se pasa.
    const wide = 'ñ'.repeat(MAX_MESSAGE_BYTES / 2 + 1);
    expect(ActionRequest.safeParse({ ...base, body: wide }).success).toBe(false);
  });

  it('un destino FIFO necesita un grupo válido', () => {
    const fifo = { action: 'sqs-send', target: `${QUEUE}.fifo`, body: 'x' };
    expect(ActionRequest.safeParse(fifo).success).toBe(false);
    expect(ActionRequest.safeParse({ ...fifo, groupId: 'pedido-1' }).success).toBe(true);
    expect(ActionRequest.safeParse({ ...fifo, groupId: 'con espacios' }).success).toBe(false);
  });

  it('no conoce acciones que no existen', () => {
    expect(ActionRequest.safeParse({ action: 'lambda-delete', target: 'x' }).success).toBe(false);
  });

  it('una Lambda solo acepta JSON como entrada', () => {
    const base = { action: 'lambda-invoke', target: 'arn:aws:lambda:us-east-1:0:function:f' };
    expect(ActionRequest.safeParse({ ...base, payload: '{"a":1}' }).success).toBe(true);
    expect(ActionRequest.safeParse({ ...base, payload: 'hola' }).success).toBe(false);
  });

  it('un evento necesita origen sin espacios ni «aws.», tipo y un objeto JSON', () => {
    const ok = {
      action: 'events-put',
      target: 'arn:aws:events:us-east-1:0:event-bus/default',
      source: 'demo.orders',
      detailType: 'Pedido',
      detail: '{"orderId":"1"}',
    };
    expect(ActionRequest.safeParse(ok).success).toBe(true);
    for (const bad of [
      { source: 'con espacio' },
      { source: 'aws.s3' },
      { detailType: '  ' },
      { detail: '[1]' },
      { detail: '"texto"' },
    ]) {
      expect(ActionRequest.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });

  it('un objeto S3 necesita una clave sin caracteres de control', () => {
    const ok = {
      action: 's3-put',
      target: 'arn:aws:s3:::recibos',
      key: 'pulse/prueba.json',
      body: '{}',
      contentType: 'application/json',
    };
    expect(ActionRequest.safeParse(ok).success).toBe(true);
    expect(ActionRequest.safeParse({ ...ok, key: 'a\nb' }).success).toBe(false);
    expect(ActionRequest.safeParse({ ...ok, key: '' }).success).toBe(false);
    expect(ActionRequest.safeParse({ ...ok, contentType: 'text/html' }).success).toBe(false);
  });
});
