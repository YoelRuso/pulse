import type { Connection, LiveEvent, QueueStats, Topology } from '@pulse/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStackUnreachableError } from '../discovery/discover.js';
import { LiveHub, type LiveSources } from './hub.js';

const A: Connection = { endpoint: 'http://localhost:4566', region: 'us-east-1' };
const B: Connection = { endpoint: 'http://localhost:4567', region: 'us-east-1' };
const AT = new Date('2026-12-07T10:00:00.000Z');

const topology = (ids: string[]): Topology => ({
  graph: { nodes: ids.map((id) => ({ id, kind: 'queue', label: id })), edges: [] },
  issues: [],
  discoveredAt: AT.toISOString(),
});
const stats = (visible: number): Record<string, QueueStats> => ({
  q: { visible, inFlight: 0, delayed: 0 },
});

/** Fuentes que responden lo que diga la prueba en cada momento. */
function fakeSources() {
  const state = {
    stats: stats(0),
    topology: topology(['q']),
    down: false,
    calls: 0,
  };
  const sources: LiveSources = {
    queueStats: async () => {
      state.calls += 1;
      if (state.down) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
      return state.stats;
    },
    topology: async () => {
      state.calls += 1;
      if (state.down) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
      return state.topology;
    },
  };
  return { state, sources };
}

const types = (events: LiveEvent[]) => events.map((e) => e.type);

describe('LiveHub', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const { state, sources } = fakeSources();
    let connection = A;
    const hub = new LiveHub(sources, () => connection, {
      statsMs: 2000,
      topologyMs: 15_000,
      now: () => AT,
    });
    const events: LiveEvent[] = [];
    return {
      state,
      hub,
      events,
      listen: () => hub.subscribe((e) => events.push(e)),
      use: (next: Connection) => {
        connection = next;
      },
    };
  }

  it('sin nadie escuchando no pregunta a LocalStack', async () => {
    const { state } = setup();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.calls).toBe(0);
  });

  it('al suscribirse envía el estado, la arquitectura y los contadores', async () => {
    const { events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    expect(types(events).sort()).toEqual(['health', 'stats', 'topology']);
    expect(events.find((e) => e.type === 'health')).toEqual({
      type: 'health',
      reachable: true,
      endpoint: A.endpoint,
    });
  });

  it('solo reenvía los contadores cuando cambian', async () => {
    const { state, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;

    await vi.advanceTimersByTimeAsync(4000);
    expect(events).toEqual([]);

    state.stats = stats(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(events).toEqual([{ type: 'stats', at: AT.toISOString(), queues: stats(3) }]);
  });

  it('avisa de un recurso nuevo en la siguiente lectura de la arquitectura', async () => {
    const { state, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;

    state.topology = topology(['q', 'q2']);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(types(events)).toEqual(['topology']);
  });

  it('avisa cuando LocalStack cae y cuando vuelve, y entonces lo envía todo de nuevo', async () => {
    const { state, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;

    state.down = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(events).toEqual([{ type: 'health', reachable: false, endpoint: A.endpoint }]);

    events.length = 0;
    state.down = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(types(events).sort()).toEqual(['health', 'stats', 'topology']);
  });

  it('quien llega tarde recibe lo último sin esperar', async () => {
    const { hub, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);

    const late: LiveEvent[] = [];
    hub.subscribe((e) => late.push(e));
    expect(types(late).sort()).toEqual(['health', 'stats', 'topology']);
  });

  it('al irse el último deja de preguntar', async () => {
    const { state, listen } = setup();
    const unsubscribe = listen();
    await vi.advanceTimersByTimeAsync(0);
    unsubscribe();
    const calls = state.calls;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.calls).toBe(calls);
  });

  it('al cambiar de conexión pregunta al nuevo LocalStack y lo envía todo', async () => {
    const { hub, events, listen, use } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;

    use(B);
    hub.reset();
    await vi.advanceTimersByTimeAsync(0);
    expect(events.find((e) => e.type === 'health')).toMatchObject({ endpoint: B.endpoint });
    expect(types(events).sort()).toEqual(['health', 'stats', 'topology']);
  });

  it('un fallo que no es de red se cuenta una vez y no se toma por LocalStack caído', async () => {
    const { state, events } = setup();
    const errors: unknown[] = [];
    const sources: LiveSources = {
      queueStats: () => Promise.reject(new Error('SQS no está activo')),
      topology: async () => state.topology,
    };
    const hub = new LiveHub(sources, () => A, { onError: (e) => errors.push(e), now: () => AT });
    hub.subscribe((e) => events.push(e));
    await vi.advanceTimersByTimeAsync(6000);
    expect(errors).toHaveLength(1);
    expect(events.filter((e) => e.type === 'health')).toEqual([
      { type: 'health', reachable: true, endpoint: A.endpoint },
    ]);
    hub.stop();
  });
});
