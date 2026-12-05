import { describe, expect, it } from 'vitest';
import { Hop } from './model.js';

describe('Hop', () => {
  const valid = {
    from: 'svc-reservas',
    to: 'arn:aws:sns:us-east-1:000000000000:reservas-events',
    transport: 'SNS Publish',
    status: 'ok',
    at: '2026-12-05T10:00:00.000Z',
  };

  it('acepta un salto válido', () => {
    expect(Hop.parse(valid)).toEqual(valid);
  });

  it('rechaza un estado desconocido', () => {
    expect(Hop.safeParse({ ...valid, status: 'lost' }).success).toBe(false);
  });

  it('rechaza una fecha que no es ISO 8601', () => {
    expect(Hop.safeParse({ ...valid, at: 'ayer' }).success).toBe(false);
  });
});
