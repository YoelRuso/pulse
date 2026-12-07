import { describe, expect, it } from 'vitest';
import {
  actionFor,
  bodyKind,
  buildRequest,
  DEFAULT_BODY,
  loadDraft,
  saveDraft,
} from './sendDraft.js';

const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos';

describe('formulario Enviar mensaje', () => {
  it('solo los tópicos y las colas reciben mensajes en este nivel', () => {
    expect(actionFor('topic')).toBe('sns-publish');
    expect(actionFor('queue')).toBe('sqs-send');
    expect(actionFor('lambda')).toBeNull();
  });

  it('distingue JSON, texto y vacío', () => {
    expect(bodyKind('{"a":1}')).toBe('json');
    expect(bodyKind('hola')).toBe('text');
    expect(bodyKind('  ')).toBe('empty');
  });

  it('valida como el backend y explica el fallo', () => {
    expect(buildRequest('sqs-send', QUEUE, 'x', '  ')).toEqual({
      ok: true,
      request: { action: 'sqs-send', target: QUEUE, body: 'x' },
    });
    expect(buildRequest('sqs-send', `${QUEUE}.fifo`, 'x', '')).toMatchObject({
      ok: false,
      message: expect.stringContaining('grupo'),
    });
  });

  it('recuerda el último mensaje de cada recurso, y sin almacenamiento usa el de ejemplo', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(loadDraft(QUEUE, storage)).toBe(DEFAULT_BODY);
    saveDraft(QUEUE, '{"b":2}', storage);
    expect(loadDraft(QUEUE, storage)).toBe('{"b":2}');
    const broken = {
      getItem: () => {
        throw new Error('sin acceso');
      },
    };
    expect(loadDraft(QUEUE, broken)).toBe(DEFAULT_BODY);
  });
});
