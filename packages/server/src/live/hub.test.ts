import type { Connection, LiveEvent, QueueStats, ServiceHealth, Topology } from '@pulse/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStackUnreachableError } from '../discovery/discover.js';
import type { LambdaInvocation } from '../trace/lambdaLogs.js';
import type { PeekedMessage } from '../trace/peek.js';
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

  it('un fallo se cuenta una vez aunque otra lectura vaya bien entre medias', async () => {
    const { state } = setup();
    const errors: unknown[] = [];
    // Los logs fallan siempre (LocalStack sin CloudWatch) y los contadores responden bien.
    const sources: LiveSources = {
      queueStats: async () => state.stats,
      topology: async () => state.topology,
      invocations: () => Promise.reject(new Error('CloudWatch Logs no está activo')),
    };
    const hub = new LiveHub(sources, () => A, {
      statsMs: 1000,
      traceMs: 1000,
      onError: (e) => errors.push(e),
      now: () => AT,
    });
    hub.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(errors).toHaveLength(1);
    hub.stop();
  });

  it('un fallo que se arregla y vuelve se cuenta otra vez', async () => {
    const { state } = setup();
    const errors: unknown[] = [];
    let failing = true;
    const sources: LiveSources = {
      queueStats: () =>
        failing ? Promise.reject(new Error('SQS no está activo')) : Promise.resolve(state.stats),
      topology: async () => state.topology,
    };
    const hub = new LiveHub(sources, () => A, {
      statsMs: 1000,
      onError: (e) => errors.push(e),
      now: () => AT,
    });
    hub.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(3000);
    failing = false;
    await vi.advanceTimersByTimeAsync(2000);
    failing = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(errors).toHaveLength(2);
    hub.stop();
  });
});

describe('LiveHub: recorrido en vivo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const TOPIC = 'arn:aws:sns:us-east-1:0:t';
  const QUEUE = 'arn:aws:sqs:us-east-1:0:q';
  const GRAPHED: Topology = {
    graph: {
      nodes: [
        { id: TOPIC, kind: 'topic', label: 't' },
        { id: QUEUE, kind: 'queue', label: 'q' },
      ],
      edges: [{ id: 'e', source: TOPIC, target: QUEUE, origin: 'discovered' }],
    },
    issues: [],
    discoveredAt: AT.toISOString(),
  };
  const message = (id: string): PeekedMessage => ({
    queue: QUEUE,
    messageId: id,
    body: JSON.stringify({
      Type: 'Notification',
      MessageId: `sns-${id}`,
      TopicArn: TOPIC,
      Message: JSON.stringify({ correlationId: `corr-${id}` }),
    }),
    sentAt: AT.toISOString(),
    receiveCount: 0,
  });

  function setup() {
    const state = { messages: [] as PeekedMessage[], peeks: 0 };
    let connection = A;
    const hub = new LiveHub(
      {
        topology: async () => GRAPHED,
        queueStats: async () => ({}),
        peek: async () => {
          state.peeks += 1;
          return state.messages;
        },
      },
      () => connection,
      { statsMs: 2000, topologyMs: 15_000, traceMs: 1000, now: () => AT },
    );
    const traces: LiveEvent[] = [];
    hub.subscribe((e) => {
      if (e.type === 'trace') traces.push(e);
    });
    return {
      state,
      hub,
      traces,
      use: (next: Connection) => {
        connection = next;
      },
    };
  }

  it('envía cada ejecución nueva una vez, aunque el mensaje siga en la cola', async () => {
    const { state, traces } = setup();
    await vi.advanceTimersByTimeAsync(1000);
    expect(traces).toEqual([]);

    state.messages = [message('1')];
    await vi.advanceTimersByTimeAsync(1000);
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      type: 'trace',
      execution: { id: 'corr-1', hops: [{ from: TOPIC, to: QUEUE, evidence: 'observed' }] },
    });

    await vi.advanceTimersByTimeAsync(3000);
    expect(traces).toHaveLength(1);
  });

  it('quien llega tarde recibe las ejecuciones recientes', async () => {
    const { state, hub } = setup();
    state.messages = [message('1'), message('2')];
    await vi.advanceTimersByTimeAsync(1000);

    const late: LiveEvent[] = [];
    hub.subscribe((e) => late.push(e));
    expect(late.filter((e) => e.type === 'trace')).toHaveLength(2);
  });

  it('al cambiar de conexión olvida lo observado en la anterior', async () => {
    const { state, hub, traces, use } = setup();
    state.messages = [message('1')];
    await vi.advanceTimersByTimeAsync(1000);
    expect(traces).toHaveLength(1);

    use(B);
    hub.reset();
    const late: LiveEvent[] = [];
    hub.subscribe((e) => late.push(e));
    expect(late.filter((e) => e.type === 'trace')).toEqual([]);
  });

  it('sin nadie escuchando deja de mirar las colas', async () => {
    const state = { peeks: 0 };
    const hub = new LiveHub(
      {
        topology: async () => GRAPHED,
        queueStats: async () => ({}),
        peek: async () => {
          state.peeks += 1;
          return [];
        },
      },
      () => A,
      { traceMs: 1000 },
    );
    const stop = hub.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(2000);
    const seen = state.peeks;
    expect(seen).toBeGreaterThan(0);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.peeks).toBe(seen);
  });
});

describe('LiveHub: logs de Lambda', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const QUEUE = 'arn:aws:sqs:us-east-1:0:q';
  const FN = 'arn:aws:lambda:us-east-1:0:function:f';
  const GRAPHED: Topology = {
    graph: {
      nodes: [
        { id: QUEUE, kind: 'queue', label: 'q' },
        { id: FN, kind: 'lambda', label: 'f' },
      ],
      edges: [{ id: 'e', source: QUEUE, target: FN, origin: 'discovered' }],
    },
    issues: [],
    discoveredAt: AT.toISOString(),
  };
  const invocation: LambdaInvocation = {
    functionName: 'f',
    requestId: 'req-1',
    startedAt: AT.toISOString(),
    failed: false,
    correlationId: 'corr-1',
  };

  function build(calls: { n: number }) {
    return new LiveHub(
      {
        topology: async () => GRAPHED,
        queueStats: async () => ({}),
        invocations: async () => {
          calls.n += 1;
          return calls.n === 1 ? [invocation] : [];
        },
      },
      () => A,
      { traceMs: 1000, now: () => AT },
    );
  }

  it('emite un trace con la invocación leída tras el primer descubrimiento', async () => {
    const calls = { n: 0 };
    const hub = build(calls);
    const traces: LiveEvent[] = [];
    hub.subscribe((e) => {
      if (e.type === 'trace') traces.push(e);
    });
    await vi.advanceTimersByTimeAsync(3000);
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      type: 'trace',
      execution: { id: 'corr-1', hops: [{ from: QUEUE, to: FN, evidence: 'inferred' }] },
    });
    hub.stop();
  });

  it('sin nadie escuchando no consulta los logs', async () => {
    const calls = { n: 0 };
    const hub = build(calls);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.n).toBe(0);
    const stop = hub.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(2000);
    const seen = calls.n;
    expect(seen).toBeGreaterThan(0);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.n).toBe(seen);
  });
});

describe('LiveHub: salud de servicios propios', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const UP = { 'pulse:node/api': { status: 'up', code: 200 } } as const;

  function setup(options: { down?: boolean } = {}) {
    const state = {
      services: { ...UP } as Record<string, ServiceHealth>,
      calls: 0,
      fail: null as Error | null,
      localStackDown: options.down ?? false,
    };
    const errors: unknown[] = [];
    const hub = new LiveHub(
      {
        topology: async () => {
          if (state.localStackDown) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
          return topology(['q']);
        },
        queueStats: async () => {
          if (state.localStackDown) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
          return stats(0);
        },
        services: async () => {
          state.calls += 1;
          if (state.fail) throw state.fail;
          return state.services;
        },
      },
      () => A,
      {
        statsMs: 2000,
        topologyMs: 15_000,
        servicesMs: 5000,
        now: () => AT,
        onError: (e) => errors.push(e),
      },
    );
    const events: LiveEvent[] = [];
    return { state, hub, events, errors, listen: () => hub.subscribe((e) => events.push(e)) };
  }

  const servicesOf = (events: LiveEvent[]) => events.filter((e) => e.type === 'services');

  it('envía la salud al suscribirse', async () => {
    const { events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    expect(servicesOf(events)).toEqual([{ type: 'services', at: AT.toISOString(), services: UP }]);
  });

  it('solo reenvía cuando cambia', async () => {
    const { state, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;

    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.calls).toBeGreaterThan(2);
    expect(servicesOf(events)).toEqual([]);

    state.services = { 'pulse:node/api': { status: 'down', code: 503 } };
    await vi.advanceTimersByTimeAsync(5000);
    expect(servicesOf(events)).toEqual([
      { type: 'services', at: AT.toISOString(), services: state.services },
    ]);
  });

  it('si no hay servicios propios no emite nada', async () => {
    const { state, events, listen } = setup();
    state.services = {};
    listen();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(state.calls).toBeGreaterThan(0);
    expect(servicesOf(events)).toEqual([]);
  });

  it('si los servicios desaparecen después de haber salido, avisa con un objeto vacío', async () => {
    const { state, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;
    state.services = {};
    await vi.advanceTimersByTimeAsync(5000);
    expect(servicesOf(events)).toEqual([{ type: 'services', at: AT.toISOString(), services: {} }]);
  });

  it('no cambia la salud de LocalStack: sin LocalStack los servicios siguen llegando', async () => {
    const { events, listen } = setup({ down: true });
    listen();
    await vi.advanceTimersByTimeAsync(0);
    expect(events.filter((e) => e.type === 'health')).toEqual([
      { type: 'health', reachable: false, endpoint: A.endpoint },
    ]);
    expect(servicesOf(events)).toHaveLength(1);
  });

  it('un servicio propio que responde no marca LocalStack como alcanzable', async () => {
    const { events, listen } = setup({ down: true });
    listen();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(events.filter((e) => e.type === 'health')).toHaveLength(1);
    expect(events.find((e) => e.type === 'health')).toMatchObject({ reachable: false });
  });

  it('una excepción se pasa a onError una sola vez y no emite nada', async () => {
    const { state, events, errors, listen } = setup();
    state.fail = new Error('boom');
    listen();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(errors).toEqual([state.fail]);
    expect(servicesOf(events)).toEqual([]);
    expect(events.filter((e) => e.type === 'health')).toEqual([
      { type: 'health', reachable: true, endpoint: A.endpoint },
    ]);
  });

  it('quien llega tarde recibe la última salud', async () => {
    const { hub, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    const late: LiveEvent[] = [];
    hub.subscribe((e) => late.push(e));
    expect(servicesOf(late)).toHaveLength(1);
  });

  it('sin nadie escuchando no pregunta, y al irse el último deja de hacerlo', async () => {
    const { state, listen } = setup();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(state.calls).toBe(0);
    const stop = listen();
    await vi.advanceTimersByTimeAsync(6000);
    const seen = state.calls;
    expect(seen).toBeGreaterThan(0);
    stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(state.calls).toBe(seen);
  });

  it('al cambiar de conexión vuelve a enviar la salud', async () => {
    const { hub, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    events.length = 0;
    hub.reset();
    await vi.advanceTimersByTimeAsync(0);
    expect(servicesOf(events)).toHaveLength(1);
  });

  it('sin fuente de servicios no hay lectura ni evento', async () => {
    const { events, listen } = (() => {
      const { sources } = fakeSources();
      const hub = new LiveHub(sources, () => A, { now: () => AT });
      const events: LiveEvent[] = [];
      return { events, listen: () => hub.subscribe((e) => events.push(e)) };
    })();
    listen();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(servicesOf(events)).toEqual([]);
  });

  it('al hacer reset a un proyecto sin servicios, limpia los anteriores en clientes ya conectados', async () => {
    const { state, hub, events, listen } = setup();
    listen();
    await vi.advanceTimersByTimeAsync(0);
    expect(servicesOf(events)).toHaveLength(1);
    events.length = 0;

    state.services = {};
    hub.reset();
    await vi.advanceTimersByTimeAsync(0);
    expect(servicesOf(events)).toEqual([{ type: 'services', at: AT.toISOString(), services: {} }]);
  });
});

describe('LiveHub: colas espía apagadas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('si spied devuelve null (espías apagadas), no marca LocalStack como alcanzable al caerse', async () => {
    const state = { down: false };
    const hub = new LiveHub(
      {
        topology: async () => {
          if (state.down) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
          return topology(['q']);
        },
        queueStats: async () => {
          if (state.down) throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
          return stats(0);
        },
        spied: async () => null,
      },
      () => A,
      { statsMs: 2000, topologyMs: 15_000, traceMs: 1000, now: () => AT },
    );
    const health: boolean[] = [];
    hub.subscribe((e) => {
      if (e.type === 'health') health.push(e.reachable);
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(health).toEqual([true]);

    state.down = true;
    await vi.advanceTimersByTimeAsync(10_000);
    // Solo pasa una vez a false: las espías apagadas no deben provocar rebotes cada segundo.
    expect(health).toEqual([true, false]);
    hub.stop();
  });
});
