import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_BYTES, messageBytes, SendRequest } from './actions.js';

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

describe('SendRequest', () => {
  it('acepta un envío a una cola estándar', () => {
    expect(SendRequest.safeParse({ action: 'sqs-send', target: QUEUE, body: '{}' }).success).toBe(
      true,
    );
  });

  it('rechaza un mensaje vacío o que pasa de 256 KiB, contando bytes y no caracteres', () => {
    const base = { action: 'sqs-send', target: QUEUE };
    expect(SendRequest.safeParse({ ...base, body: '' }).success).toBe(false);
    expect(SendRequest.safeParse({ ...base, body: 'a'.repeat(MAX_MESSAGE_BYTES) }).success).toBe(
      true,
    );
    // «ñ» ocupa 2 bytes: la mitad más uno ya se pasa.
    const wide = 'ñ'.repeat(MAX_MESSAGE_BYTES / 2 + 1);
    expect(SendRequest.safeParse({ ...base, body: wide }).success).toBe(false);
  });

  it('un destino FIFO necesita un grupo válido', () => {
    const fifo = { action: 'sqs-send', target: `${QUEUE}.fifo`, body: 'x' };
    expect(SendRequest.safeParse(fifo).success).toBe(false);
    expect(SendRequest.safeParse({ ...fifo, groupId: 'pedido-1' }).success).toBe(true);
    expect(SendRequest.safeParse({ ...fifo, groupId: 'con espacios' }).success).toBe(false);
  });

  it('solo conoce las acciones de este nivel', () => {
    expect(SendRequest.safeParse({ action: 'lambda-invoke', target: 'x', body: 'x' }).success).toBe(
      false,
    );
  });
});
