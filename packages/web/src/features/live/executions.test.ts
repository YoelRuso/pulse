import type { Execution, Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import {
  EXECUTION_LIMIT,
  executionOutcome,
  firstHop,
  hasInferred,
  lastHop,
  lastHopAt,
  upsertExecution,
} from './executions.js';

const hop = (over: Partial<Hop> = {}): Hop => ({
  from: 'a',
  to: 'b',
  transport: 'SNS Publish',
  status: 'ok',
  at: '2026-01-01T10:00:00.000Z',
  ...over,
});
const exec = (id: string, hops: Hop[] = [hop()]): Execution => ({ id, hops });

describe('upsertExecution', () => {
  it('pone la ejecución nueva la primera', () => {
    expect(upsertExecution([exec('a')], exec('b')).map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('sustituye la del mismo id y la sube arriba', () => {
    const updated = exec('a', [hop(), hop({ to: 'c' })]);
    const result = upsertExecution([exec('c'), exec('b'), exec('a')], updated);
    expect(result.map((e) => e.id)).toEqual(['a', 'c', 'b']);
    expect(result[0]).toBe(updated);
  });

  it('recorta por el final al pasar el límite', () => {
    const result = upsertExecution([exec('c'), exec('b'), exec('a')], exec('d'), 3);
    expect(result.map((e) => e.id)).toEqual(['d', 'c', 'b']);
  });

  it('no modifica la lista original y usa 200 por defecto', () => {
    const list = [exec('a')];
    upsertExecution(list, exec('b'));
    expect(list).toHaveLength(1);
    const many = Array.from({ length: EXECUTION_LIMIT }, (_, i) => exec(`e${i}`));
    expect(upsertExecution(many, exec('new'))).toHaveLength(EXECUTION_LIMIT);
  });
});

describe('executionOutcome', () => {
  it('es ok si todos los saltos van bien', () => {
    expect(executionOutcome(exec('a'))).toBe('ok');
    expect(executionOutcome(exec('a', []))).toBe('ok');
  });

  it('es error si algún salto falla', () => {
    expect(executionOutcome(exec('a', [hop(), hop({ status: 'error' })]))).toBe('error');
  });

  it('es dlq si algún salto acabó en la DLQ, aunque haya errores', () => {
    expect(executionOutcome(exec('a', [hop({ status: 'error' }), hop({ status: 'dlq' })]))).toBe(
      'dlq',
    );
  });
});

describe('saltos de una ejecución', () => {
  it('da el primer y el último salto, o nada si no hay', () => {
    const e = exec('a', [hop({ to: 'x' }), hop({ to: 'y' })]);
    expect(firstHop(e)?.to).toBe('x');
    expect(lastHop(e)?.to).toBe('y');
    expect(firstHop(exec('a', []))).toBeUndefined();
    expect(lastHop(exec('a', []))).toBeUndefined();
  });

  it('lastHopAt devuelve la hora mayor, estén o no en orden', () => {
    const e = exec('a', [
      hop({ at: '2026-01-01T10:00:05.000Z' }),
      hop({ at: '2026-01-01T10:00:09.000Z' }),
      hop({ at: '2026-01-01T10:00:01.000Z' }),
    ]);
    expect(lastHopAt(e)).toBe('2026-01-01T10:00:09.000Z');
    expect(lastHopAt(exec('a', []))).toBeUndefined();
  });

  it('hasInferred detecta los saltos deducidos', () => {
    expect(hasInferred(exec('a', [hop({ evidence: 'observed' })]))).toBe(false);
    expect(hasInferred(exec('a', [hop(), hop({ evidence: 'inferred' })]))).toBe(true);
  });
});
