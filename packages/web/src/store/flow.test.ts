import type { Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { edgeDimmed, nodeDimmed, useFlowStore } from './flow.js';
import { edgeKey, pathOf } from './trace.js';

const hop = (from: string, to: string): Hop => ({
  from,
  to,
  transport: 'SNS Publish',
  status: 'ok',
  at: '2026-12-07T10:00:00.000Z',
});

describe('atenuación del recorrido', () => {
  const path = pathOf([hop('a', 'b'), hop('b', 'c')]);

  it('sin traza no se atenúa nada, aunque haya recorrido', () => {
    const s = { path, completed: [], inFlight: null };
    expect(nodeDimmed(s, 'x')).toBe(false);
    expect(edgeDimmed(s, edgeKey('x', 'y'))).toBe(false);
  });

  it('con traza se atenúa lo que queda fuera del recorrido', () => {
    const s = { path, completed: [], inFlight: hop('a', 'b') };
    expect(nodeDimmed(s, 'c')).toBe(false);
    expect(nodeDimmed(s, 'x')).toBe(true);
    expect(edgeDimmed(s, edgeKey('b', 'c'))).toBe(false);
    expect(edgeDimmed(s, edgeKey('a', 'c'))).toBe(true);
  });

  it('sin recorrido conocido (en vivo) no se atenúa nada', () => {
    const s = { path: null, completed: [hop('a', 'b')], inFlight: null };
    expect(nodeDimmed(s, 'x')).toBe(false);
  });
});

describe('setLiveStats', () => {
  it('pone los contadores de las colas y borra la traza de la simulación que hubiera', () => {
    useFlowStore
      .getState()
      .setTrace({ completed: [hop('a', 'b')], inFlight: null, hopDurationMs: 0 });
    useFlowStore.getState().setLiveStats({ q: { visible: 4, inFlight: 1, delayed: 0 } });
    const s = useFlowStore.getState();
    expect(s.completed).toEqual([]);
    expect(s.statsSource).toBe('live');
    expect(s.stats).toEqual({
      q: { received: 0, sent: 0, errors: 0, queued: 4, inFlight: 1, delayed: 0 },
    });
  });
});

describe('setLiveTrace', () => {
  it('anima los saltos en vivo sin tocar los contadores de LocalStack, y conviven', () => {
    const store = useFlowStore.getState();
    store.setLiveStats({ q: { visible: 2, inFlight: 0, delayed: 0 } });
    const moving = hop('a', 'b');
    useFlowStore.getState().setLiveTrace({ completed: [], inFlight: moving, hopDurationMs: 1200 });
    let s = useFlowStore.getState();
    expect(s.inFlight).toBe(moving);
    expect(s.edgeStates).toEqual({ 'a>b': 'active' });
    expect(s.stats.q?.queued).toBe(2);
    expect(s.statsSource).toBe('live');

    // Llegan contadores nuevos a mitad del salto: la animación sigue.
    const seq = s.inFlightSeq;
    useFlowStore.getState().setLiveStats({ q: { visible: 3, inFlight: 0, delayed: 0 } });
    s = useFlowStore.getState();
    expect(s.inFlight).toBe(moving);
    expect(s.inFlightSeq).toBe(seq);
    expect(s.stats.q?.queued).toBe(3);
  });

  it('no arrastra los contadores de la simulación al modo en vivo', () => {
    useFlowStore
      .getState()
      .setTrace({ completed: [hop('a', 'b')], inFlight: null, hopDurationMs: 0 });
    useFlowStore
      .getState()
      .setLiveTrace({ completed: [hop('a', 'b')], inFlight: null, hopDurationMs: 0 });
    expect(useFlowStore.getState().stats).toEqual({});
  });
});

describe('servicios propios', () => {
  it('setServices guarda la salud por id de nodo y la sustituye entera', () => {
    useFlowStore.getState().setServices({ 'pulse:node/api': { status: 'up', code: 200 } });
    expect(useFlowStore.getState().services).toEqual({
      'pulse:node/api': { status: 'up', code: 200 },
    });
    useFlowStore.getState().setServices({ 'pulse:node/db': { status: 'unreachable' } });
    expect(useFlowStore.getState().services).toEqual({
      'pulse:node/db': { status: 'unreachable' },
    });
  });

  it('clear vacía la salud, junto con el resto', () => {
    useFlowStore.getState().setServices({ 'pulse:node/api': { status: 'down', code: 503 } });
    useFlowStore.getState().setLiveStats({ q: { visible: 1, inFlight: 0, delayed: 0 } });
    useFlowStore.getState().clear();
    const s = useFlowStore.getState();
    expect(s.services).toEqual({});
    expect(s.stats).toEqual({});
    expect(s.statsSource).toBe('trace');
  });
});
