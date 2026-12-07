import type { Execution, Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { formatBody, RECENT_LIMIT, recentMessages } from './recentMessages.js';

const NODE = 'arn:aws:sqs:sa-east-1:333333333333:facturas';
const OTHER = 'arn:aws:sns:sa-east-1:333333333333:avisos';

const hop = (at: string, over: Partial<Hop> = {}): Hop => ({
  from: OTHER,
  to: NODE,
  transport: 'SNS Publish',
  status: 'ok',
  at,
  ...over,
});

const at = (second: number) => new Date(Date.UTC(2026, 11, 7, 9, 0, second)).toISOString();

describe('recentMessages', () => {
  it('sin ejecuciones devuelve una lista vacía', () => {
    expect(recentMessages([], NODE)).toEqual([]);
  });

  it('solo incluye los saltos que llegan al nodo', () => {
    const executions: Execution[] = [
      {
        id: 'e1',
        hops: [hop(at(1)), hop(at(2), { to: OTHER, from: NODE }), hop(at(3), { to: 'otro' })],
      },
    ];
    const out = recentMessages(executions, NODE);
    expect(out).toHaveLength(1);
    expect(out[0]?.at).toBe(at(1));
  });

  it('los más recientes primero, mezclando ejecuciones', () => {
    const executions: Execution[] = [
      { id: 'e1', hops: [hop(at(1)), hop(at(5))] },
      { id: 'e2', hops: [hop(at(3))] },
    ];
    expect(recentMessages(executions, NODE).map((m) => m.at)).toEqual([at(5), at(3), at(1)]);
  });

  it('respeta el límite, y por defecto es RECENT_LIMIT', () => {
    const hops = Array.from({ length: RECENT_LIMIT + 5 }, (_, i) => hop(at(i)));
    const executions: Execution[] = [{ id: 'e1', hops }];
    expect(recentMessages(executions, NODE)).toHaveLength(RECENT_LIMIT);
    const limited = recentMessages(executions, NODE, 2);
    expect(limited.map((m) => m.at)).toEqual([at(RECENT_LIMIT + 4), at(RECENT_LIMIT + 3)]);
  });

  it('la key es única por ejecución y salto, aunque el instante coincida', () => {
    const executions: Execution[] = [
      { id: 'e1', hops: [hop(at(1)), hop(at(1))] },
      { id: 'e2', hops: [hop(at(1))] },
    ];
    const keys = recentMessages(executions, NODE).map((m) => m.key);
    expect(new Set(keys).size).toBe(3);
    expect(keys).toContain('e1#0');
    expect(keys).toContain('e1#1');
    expect(keys).toContain('e2#0');
  });

  it('conserva correlationId y evidence solo si existen', () => {
    const executions: Execution[] = [
      { id: 'e1', correlationId: 'c-9', hops: [hop(at(2), { evidence: 'observed' })] },
      { id: 'e2', hops: [hop(at(1))] },
    ];
    const [first, second] = recentMessages(executions, NODE);
    expect(first).toMatchObject({ correlationId: 'c-9', evidence: 'observed', executionId: 'e1' });
    expect(second).not.toHaveProperty('correlationId');
    expect(second).not.toHaveProperty('evidence');
  });

  it('copia origen, estado y mensaje del salto', () => {
    const executions: Execution[] = [
      { id: 'e1', hops: [hop(at(1), { status: 'dlq', message: { id: 7 } })] },
    ];
    expect(recentMessages(executions, NODE)[0]).toMatchObject({
      from: OTHER,
      status: 'dlq',
      message: { id: 7 },
    });
  });
});

describe('formatBody', () => {
  it('un JSON en texto se sangra', () => {
    expect(formatBody('{"a":1,"b":[2]}')).toBe(JSON.stringify({ a: 1, b: [2] }, null, 2));
  });

  it('un texto que no es JSON se deja tal cual', () => {
    expect(formatBody('pedido 42 {roto')).toBe('pedido 42 {roto');
  });

  it('un objeto se muestra como JSON sangrado', () => {
    expect(formatBody({ ok: true })).toBe('{\n  "ok": true\n}');
  });

  it('undefined y null dan cadena vacía', () => {
    expect(formatBody(undefined)).toBe('');
    expect(formatBody(null)).toBe('');
  });
});
