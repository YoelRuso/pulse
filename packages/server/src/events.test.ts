// `GET /api/events` con un servidor de verdad: la respuesta no termina, así que `inject` no sirve.
import { HEARTBEAT_EVENT, type LiveEvent, type Topology } from '@pulse/shared';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, MAX_EVENT_STREAMS } from './app.js';

const config = {
  endpoint: 'http://localhost:4566',
  region: 'us-east-1',
  port: 0,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
};

const TOPOLOGY: Topology = {
  graph: { nodes: [{ id: 'q', kind: 'queue', label: 'q' }], edges: [] },
  issues: [],
  discoveredAt: '2026-12-07T10:00:00.000Z',
};

type App = ReturnType<typeof buildApp>;
let app: App | null = null;
const opened: AbortController[] = [];

afterEach(async () => {
  for (const c of opened.splice(0)) c.abort();
  await app?.close();
  app = null;
});

async function start(visible: () => number = () => 2, heartbeatMs?: number) {
  app = buildApp(config, {
    logLevel: 'silent',
    discoverTopology: async () => TOPOLOGY,
    queueStats: async () => ({ q: { visible: visible(), inFlight: 0, delayed: 0 } }),
    peek: async () => [],
    invocations: async () => [],
    live: { statsMs: 50, topologyMs: 1000 },
    ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function open(base: string) {
  const controller = new AbortController();
  opened.push(controller);
  return fetch(`${base}/api/events`, { signal: controller.signal });
}

/** Lector de los mensajes SSE de una respuesta: cada llamada espera a `count` eventos más. */
function eventReader(res: Response) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  const pending: LiveEvent[] = [];
  return async (count: number): Promise<LiveEvent[]> => {
    while (pending.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split('\n');
        // Los eventos con nombre (el latido) no son `LiveEvent`.
        if (lines.some((line) => line.startsWith('event: '))) continue;
        const data = lines.find((line) => line.startsWith('data: '));
        if (data) pending.push(JSON.parse(data.slice(6)) as LiveEvent);
      }
    }
    return pending.splice(0, count);
  };
}

describe('GET /api/events', () => {
  it('envía el estado, la arquitectura y los contadores como SSE', async () => {
    const res = await open(await start());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const events = await eventReader(res)(3);
    expect(events.map((e) => e.type).sort()).toEqual(['health', 'stats', 'topology']);
    expect(events.find((e) => e.type === 'stats')).toMatchObject({
      queues: { q: { visible: 2, inFlight: 0, delayed: 0 } },
    });
  });

  it('envía los contadores cuando cambian', async () => {
    let visible = 0;
    const read = eventReader(await open(await start(() => visible)));
    await read(3);
    visible = 5;
    const [next] = await read(1);
    expect(next).toMatchObject({ type: 'stats', queues: { q: { visible: 5 } } });
  });

  it('late con un evento con nombre, que el front puede oír', async () => {
    const res = await open(await start(() => 2, 20));
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    while (!text.includes(`event: ${HEARTBEAT_EVENT}\n`)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += value;
    }
    expect(text).toContain(`event: ${HEARTBEAT_EVENT}\ndata: {}\n\n`);
  });

  it('rechaza un Host que no es local, como el resto de la API', async () => {
    await start();
    // `fetch` no deja cambiar el Host: se prueba sin red, el rechazo llega antes de abrir nada.
    const res = await app!.inject({
      method: 'GET',
      url: '/api/events',
      headers: { host: 'evil.example' },
    });
    expect(res.statusCode).toBe(403);
  });

  it(`admite como mucho ${MAX_EVENT_STREAMS} ventanas a la vez`, async () => {
    const base = await start();
    const streams = await Promise.all(Array.from({ length: MAX_EVENT_STREAMS }, () => open(base)));
    expect(streams.every((s) => s.status === 200)).toBe(true);
    const extra = await open(base);
    expect(extra.status).toBe(503);
  });

  it('cierra el servidor aunque haya ventanas escuchando', async () => {
    await eventReader(await open(await start()))(1);
    await app?.close();
    app = null;
  });
});
