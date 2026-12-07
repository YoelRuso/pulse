import type { Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { urbanMove } from '../features/simulation/fixture.js';
import {
  deriveActivity,
  deriveEdgeStates,
  deriveStats,
  lastHopFor,
  summarizeTrace,
  toRows,
  touchedNodes,
} from './trace.js';

const at = '2026-12-05T10:00:00.000Z';
const hopsOf = (id: string): Hop[] => {
  const scenario = urbanMove.scenarios.find((s) => s.id === id);
  if (!scenario) throw new Error(`No existe el escenario ${id}`);
  return scenario.steps.map(({ note: _n, ...hop }) => ({ ...hop, at }));
};

describe('lastHopFor', () => {
  const hops = hopsOf('res');

  it('devuelve el último mensaje recibido o enviado por el nodo', () => {
    expect(lastHopFor(hops, 'q-disp', 'in')?.from).toBe('sns-res');
    expect(lastHopFor(hops, 'sns-res', 'out')?.to).toBe('q-ing');
  });

  it('devuelve null si el nodo no ha participado', () => {
    expect(lastHopFor(hops, 'svc-ident', 'in')).toBeNull();
  });
});

describe('toRows', () => {
  it('pone el salto en curso al final con estado running', () => {
    const hops = hopsOf('err');
    const rows = toRows(hops.slice(0, 3), hops[3] ?? null);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'running']);
    expect(rows.at(-1)?.index).toBe(3);
  });

  it('conserva el estado de error y DLQ de los saltos terminados', () => {
    expect(toRows(hopsOf('err'), null).map((r) => r.status)).toEqual([
      'ok',
      'ok',
      'ok',
      'error',
      'error',
      'error',
      'dlq',
    ]);
  });
});

describe('deriveStats', () => {
  it('en el fallo controlado: 3 errores en Historial y 1 mensaje en la DLQ', () => {
    const stats = deriveStats(hopsOf('err'));
    expect(stats['svc-hist']).toMatchObject({ errors: 3, received: 0 });
    expect(stats['q-dlq']).toMatchObject({ queued: 1, received: 1 });
    expect(stats['q-hist']).toMatchObject({ queued: 0 });
  });

  it('una cola consumida queda vacía', () => {
    const stats = deriveStats(hopsOf('res'));
    expect(stats['q-disp']).toMatchObject({ received: 1, sent: 1, queued: 0 });
    expect(stats['sns-res']).toMatchObject({ sent: 3 });
  });
});

describe('deriveEdgeStates', () => {
  it('marca el salto en curso como activo y los terminados como hechos', () => {
    const hops = hopsOf('err');
    const states = deriveEdgeStates(hops.slice(0, 2), hops[2] ?? null);
    expect(states['app-usr>svc-viaj']).toBe('done');
    expect(states['sns-viaj>q-hist']).toBe('active');
  });

  it('una conexión que solo ha fallado queda en error', () => {
    const states = deriveEdgeStates(hopsOf('err').slice(0, 4), null);
    expect(states['q-hist>svc-hist']).toBe('error');
  });
});

describe('deriveActivity', () => {
  it('el destino del último salto con error queda en error', () => {
    expect(deriveActivity(hopsOf('err').slice(0, 4), null)).toEqual({ 'svc-hist': 'error' });
  });

  it('al terminar sin errores no queda ningún nodo trabajando', () => {
    expect(deriveActivity(hopsOf('res'), null)).toEqual({});
  });

  it('mientras viaja un mensaje trabaja quien lo envía', () => {
    const hops = hopsOf('res');
    expect(deriveActivity(hops.slice(0, 1), hops[1] ?? null)).toEqual({ 'svc-res': 'running' });
  });
});

describe('touchedNodes', () => {
  const hops = hopsOf('res');

  it('reúne origen y destino de los saltos, contando el que está en curso', () => {
    const [first, second] = hops;
    if (!first || !second) throw new Error('El escenario tiene al menos dos pasos');
    expect(touchedNodes([first], second)).toEqual(
      new Set([first.from, first.to, second.from, second.to]),
    );
  });

  it('sin traza no hay ninguno', () => {
    expect(touchedNodes([], null).size).toBe(0);
  });
});

describe('summarizeTrace', () => {
  it('cuenta pasos, recursos en orden y el último fallo', () => {
    const hops = hopsOf('err');
    const summary = summarizeTrace(hops, null);
    expect(summary.steps).toBe(hops.length);
    expect(summary.resources[0]).toBe(hops[0]?.from);
    expect(new Set(summary.resources).size).toBe(summary.resources.length);
    expect(summary.failures).toBe(hops.filter((h) => h.status !== 'ok').length);
    expect(summary.lastFailure).toBe(hops.at(-1));
  });

  it('el salto en curso cuenta como paso, pero no como fallo', () => {
    const [first, second] = hopsOf('res');
    if (!first || !second) throw new Error('El escenario tiene al menos dos pasos');
    const summary = summarizeTrace([first], { ...second, status: 'error' });
    expect(summary.steps).toBe(2);
    expect(summary.failures).toBe(0);
    expect(summary.lastFailure).toBeNull();
  });
});
