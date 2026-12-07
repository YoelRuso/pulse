import { describe, expect, it } from 'vitest';
import { LiveEvent } from './live.js';

describe('LiveEvent', () => {
  it('acepta contadores de colas', () => {
    const event = {
      type: 'stats',
      at: '2026-12-07T10:00:00.000Z',
      queues: { 'arn:aws:sqs:us-east-1:000000000000:q': { visible: 2, inFlight: 1, delayed: 0 } },
    };
    expect(LiveEvent.parse(event)).toEqual(event);
  });

  it('rechaza un contador negativo o un tipo desconocido', () => {
    const queues = { q: { visible: -1, inFlight: 0, delayed: 0 } };
    expect(
      LiveEvent.safeParse({ type: 'stats', at: '2026-12-07T10:00:00.000Z', queues }).success,
    ).toBe(false);
    expect(LiveEvent.safeParse({ type: 'otro' }).success).toBe(false);
  });
});
