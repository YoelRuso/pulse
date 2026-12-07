import { describe, expect, it } from 'vitest';
import { SpyRequest, SpyStatus } from './spies.js';

describe('colas espía', () => {
  it('la petición solo acepta encender o apagar', () => {
    expect(SpyRequest.parse({ enabled: true })).toEqual({ enabled: true });
    expect(SpyRequest.safeParse({ enabled: 'sí' }).success).toBe(false);
    expect(SpyRequest.safeParse({}).success).toBe(false);
  });

  it('el estado cuenta lo espiado y puede explicar un fallo', () => {
    const status = { enabled: true, spied: 2, error: 'LocalStack no responde' };
    expect(SpyStatus.parse(status)).toEqual(status);
    expect(SpyStatus.safeParse({ enabled: false, spied: -1 }).success).toBe(false);
  });
});
