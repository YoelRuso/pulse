import type { Execution, Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { enqueue, FRESH_MS, isFresh, MAX_QUEUE } from './useLivePlayback.js';

const NOW = Date.parse('2026-12-07T10:00:00.000Z');

const hop = (at: string): Hop => ({ from: 'a', to: 'b', transport: 'sqs', status: 'ok', at });
const execution = (id: string, ...ats: string[]): Execution => ({ id, hops: ats.map(hop) });
const iso = (ms: number) => new Date(ms).toISOString();

describe('isFresh', () => {
  it('es reciente si su último salto es de hace poco', () => {
    expect(isFresh(execution('e', iso(NOW - 1_000)), NOW)).toBe(true);
  });

  it('es reciente justo en el límite', () => {
    expect(isFresh(execution('e', iso(NOW - FRESH_MS)), NOW)).toBe(true);
  });

  it('es antigua si su último salto pasó hace más del margen', () => {
    expect(isFresh(execution('e', iso(NOW - FRESH_MS - 1)), NOW)).toBe(false);
  });

  it('cuenta el salto más reciente, no el primero', () => {
    const e = execution('e', iso(NOW - 3_600_000), iso(NOW - 500));
    expect(isFresh(e, NOW)).toBe(true);
  });

  it('no es reciente si no tiene saltos', () => {
    expect(isFresh(execution('e'), NOW)).toBe(false);
  });

  it('no es reciente si la hora no es válida', () => {
    expect(isFresh(execution('e', 'no es una fecha'), NOW)).toBe(false);
  });
});

describe('enqueue', () => {
  it('añade la ejecución al final', () => {
    const a = execution('a', iso(NOW));
    const b = execution('b', iso(NOW));
    expect(enqueue([a], b).map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('sustituye la versión anterior del mismo id y la mueve al final', () => {
    const a1 = execution('a', iso(NOW));
    const b = execution('b', iso(NOW));
    const a2 = execution('a', iso(NOW), iso(NOW + 1_000));
    const result = enqueue([a1, b], a2);
    expect(result.map((e) => e.id)).toEqual(['b', 'a']);
    expect(result[1]).toBe(a2);
  });

  it('recorta a MAX_QUEUE quitando las más antiguas', () => {
    const all = Array.from({ length: MAX_QUEUE + 2 }, (_, i) => execution(`e${i}`, iso(NOW)));
    let queue: Execution[] = [];
    for (const e of all) queue = enqueue(queue, e);
    expect(queue).toHaveLength(MAX_QUEUE);
    expect(queue.map((e) => e.id)).toEqual(all.slice(-MAX_QUEUE).map((e) => e.id));
  });

  it('no muta la cola de entrada', () => {
    const queue = [execution('a', iso(NOW))];
    const copy = [...queue];
    const result = enqueue(queue, execution('b', iso(NOW)));
    expect(queue).toEqual(copy);
    expect(result).not.toBe(queue);
  });
});
