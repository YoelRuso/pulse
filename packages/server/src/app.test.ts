import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { QueueMessages } from '@pulse/shared';
import type { Connection, Graph, SpyStatus, Topology } from '@pulse/shared';
import { buildApp, CONTENT_SECURITY_POLICY } from './app.js';
import { LocalStackUnreachableError } from './discovery/discover.js';
import { PeekUnavailableError, type PeekedMessage } from './trace/peek.js';
import { loadProject, ProjectState } from './project/state.js';

const config = {
  endpoint: 'http://localhost:4566',
  region: 'us-east-1',
  port: 0,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
};

const TOPOLOGY: Topology = {
  graph: { nodes: [{ id: 'arn:aws:sns:us-east-1:1:t', kind: 'topic', label: 't' }], edges: [] },
  issues: [],
  discoveredAt: '2026-12-06T10:00:00.000Z',
};

describe('API', () => {
  const app = buildApp(config, { logLevel: 'silent' });

  it('responde en /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('devuelve la topología descubierta', async () => {
    const withTopology = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => TOPOLOGY,
    });
    const res = await withTopology.inject({ method: 'GET', url: '/api/topology' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(TOPOLOGY);
  });

  it('responde 503 con un mensaje claro si LocalStack no está', async () => {
    const down = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => {
        throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
      },
    });
    const res = await down.inject({ method: 'GET', url: '/api/topology' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'No se puede conectar con LocalStack en http://localhost:4566',
    });
  });

  it('un fallo inesperado es un 500 sin detalles internos', async () => {
    const broken = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => {
        throw new Error('detalle interno');
      },
    });
    const res = await broken.inject({ method: 'GET', url: '/api/topology' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('detalle interno');
  });

  it('rechaza peticiones con un Host que no es local (DNS rebinding)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: 'evil.example:4700' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('acepta 127.0.0.1 con cualquier puerto', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: '127.0.0.1:53124' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('envía la política de seguridad de contenido', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
  });
});

describe('front estático', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-static-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Pulse</title>');
  const app = buildApp(config, { staticDir: dir, logLevel: 'silent' });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('sirve index.html en la raíz', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<title>Pulse</title>');
  });

  it('devuelve index.html en rutas del front', async () => {
    const res = await app.inject({ method: 'GET', url: '/escenarios/fallo' });
    expect(res.body).toContain('<title>Pulse</title>');
  });

  it('la API sigue respondiendo, y una ruta de API desconocida da 404', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/nada' })).statusCode).toBe(404);
  });
});

describe('conexión', () => {
  const put = (app: ReturnType<typeof buildApp>, body: unknown, origin?: string) =>
    app.inject({
      method: 'PUT',
      url: '/api/connection',
      payload: body as object,
      headers: origin ? { origin } : {},
    });

  it('empieza con la configuración y cambia en marcha', async () => {
    const seen: string[] = [];
    const app = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async (c) => {
        seen.push(`${c.endpoint} ${c.region}`);
        return TOPOLOGY;
      },
    });
    expect((await app.inject({ method: 'GET', url: '/api/connection' })).json()).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'us-east-1',
    });

    const res = await put(app, { endpoint: 'http://127.0.0.1:4567/', region: 'eu-south-2' });
    expect(res.statusCode).toBe(200);
    // Se guarda el origen, sin la barra final.
    expect(res.json()).toEqual({ endpoint: 'http://127.0.0.1:4567', region: 'eu-south-2' });

    await app.inject({ method: 'GET', url: '/api/topology' });
    expect(seen).toEqual(['http://127.0.0.1:4567 eu-south-2']);
  });

  it('nunca acepta un endpoint que no sea local', async () => {
    const app = buildApp(config, { logLevel: 'silent' });
    const res = await put(app, {
      endpoint: 'https://sqs.us-east-1.amazonaws.com',
      region: 'us-east-1',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/local/);
    // La conexión no ha cambiado.
    expect((await app.inject({ method: 'GET', url: '/api/connection' })).json().endpoint).toBe(
      'http://localhost:4566',
    );
  });

  it('rechaza una región o un cuerpo que no se entienden', async () => {
    const app = buildApp(config, { logLevel: 'silent' });
    expect(
      (await put(app, { endpoint: 'http://localhost:4566', region: 'europa' })).statusCode,
    ).toBe(400);
    expect((await put(app, { nada: 1 })).statusCode).toBe(400);
  });

  it('el aviso de LocalStack caído nombra la conexión activa', async () => {
    const app = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => {
        throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
      },
    });
    await put(app, { endpoint: 'http://localhost:4599', region: 'us-east-1' });
    const res = await app.inject({ method: 'GET', url: '/api/topology' });
    expect(res.json().error).toContain('http://localhost:4599');
  });

  it('prueba un endpoint local y rechaza los demás', async () => {
    const asked: string[] = [];
    const app = buildApp(config, {
      logLevel: 'silent',
      probe: async (endpoint) => {
        asked.push(endpoint);
        return { endpoint, reachable: true, version: '2026.10.3', services: ['sqs'] };
      },
    });
    const ok = await app.inject({
      method: 'POST',
      url: '/api/connection/test',
      payload: { endpoint: 'http://localhost:4567' },
    });
    expect(ok.json()).toMatchObject({ reachable: true, version: '2026.10.3' });

    const far = await app.inject({
      method: 'POST',
      url: '/api/connection/test',
      payload: { endpoint: 'http://169.254.169.254' },
    });
    expect(far.statusCode).toBe(400);
    expect(asked).toEqual(['http://localhost:4567']);
  });

  it('detecta los LocalStack que responden en los puertos habituales', async () => {
    const app = buildApp(config, {
      logLevel: 'silent',
      probe: async (endpoint) => ({
        endpoint,
        reachable: endpoint.endsWith(':4566'),
        services: [],
      }),
    });
    const res = await app.inject({ method: 'GET', url: '/api/connection/detect' });
    expect(res.json().map((h: { endpoint: string }) => h.endpoint)).toEqual([
      'http://localhost:4566',
    ]);
  });

  describe('contra CSRF', () => {
    const body = { endpoint: 'http://localhost:4567', region: 'us-east-1' };

    it('rechaza cambios que llegan desde otra web', async () => {
      const app = buildApp(config, { logLevel: 'silent' });
      for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example']) {
        expect((await put(app, body, origin)).statusCode, origin).toBe(403);
      }
      expect((await app.inject({ method: 'GET', url: '/api/connection' })).json().endpoint).toBe(
        'http://localhost:4566',
      );
    });

    it('acepta el front de Pulse (Vite o el escritorio)', async () => {
      const app = buildApp(config, { logLevel: 'silent' });
      expect((await put(app, body, 'http://localhost:5173')).statusCode).toBe(200);
      expect((await put(app, body, 'http://127.0.0.1:53124')).statusCode).toBe(200);
    });
  });
});

describe('colas espía', () => {
  /** Un gestor falso: guarda su estado y apunta qué se le ha pedido. */
  function fakeSpies(connection: Connection) {
    const state: SpyStatus = { enabled: false, spied: 0 };
    const spies = {
      connection,
      enabledWith: [] as Graph[],
      disabled: 0,
      failWith: undefined as unknown,
      status: (): SpyStatus => ({ ...state }),
      enable: async (graph: Graph): Promise<SpyStatus> => {
        spies.enabledWith.push(graph);
        if (spies.failWith) throw spies.failWith;
        state.enabled = true;
        state.spied = graph.nodes.length;
        return { ...state };
      },
      disable: async (): Promise<SpyStatus> => {
        spies.disabled += 1;
        state.enabled = false;
        state.spied = 0;
        return { ...state };
      },
      poll: async () => [],
    };
    return spies;
  }

  function setup() {
    const created: ReturnType<typeof fakeSpies>[] = [];
    const app = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => TOPOLOGY,
      spies: (connection) => {
        const spies = fakeSpies(connection);
        created.push(spies);
        return spies;
      },
    });
    const put = (body: unknown, origin?: string) =>
      app.inject({
        method: 'PUT',
        url: '/api/spies',
        payload: body as object,
        headers: origin ? { origin } : {},
      });
    return { app, created, put };
  }

  it('GET /api/spies devuelve el estado del gestor', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'GET', url: '/api/spies' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: false, spied: 0 });
  });

  it('PUT con un cuerpo no válido es un 400 y no toca nada', async () => {
    const { created, put } = setup();
    for (const body of [{}, { enabled: 'sí' }, { enabled: 1 }]) {
      expect((await put(body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    const bare = await setup().app.inject({ method: 'PUT', url: '/api/spies' });
    expect(bare.statusCode).toBe(400);
    expect(created[0]!.enabledWith).toEqual([]);
    expect(created[0]!.disabled).toBe(0);
  });

  it('PUT {enabled:true} enciende con el grafo descubierto y devuelve el estado', async () => {
    const { created, put } = setup();
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: true, spied: 1 });
    expect(created[0]!.enabledWith).toEqual([TOPOLOGY.graph]);
  });

  it('PUT {enabled:false} apaga y devuelve el estado', async () => {
    const { created, put } = setup();
    await put({ enabled: true });
    const res = await put({ enabled: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: false, spied: 0 });
    expect(created[0]!.disabled).toBe(1);
  });

  it('PUT desde un origen que no es local es un 403 y no llega al gestor', async () => {
    const { created, put } = setup();
    for (const origin of ['https://evil.example', 'null']) {
      expect((await put({ enabled: true }, origin)).statusCode, origin).toBe(403);
    }
    expect(created[0]!.enabledWith).toEqual([]);
    expect((await put({ enabled: true }, 'http://localhost:5173')).statusCode).toBe(200);
  });

  it('si LocalStack no responde al encender, es un 503 con un mensaje claro', async () => {
    const { created, put } = setup();
    created[0]!.failWith = new LocalStackUnreachableError(new Error('ECONNREFUSED'));
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'No se puede conectar con LocalStack en http://localhost:4566',
    });
  });

  it('si LocalStack rechaza la petición es un 400 que nombra el error', async () => {
    const { created, put } = setup();
    created[0]!.failWith = Object.assign(new Error('x'), {
      name: 'AccessDenied',
      $metadata: { httpStatusCode: 403 },
    });
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('AccessDenied');
  });

  it('un fallo inesperado al encender es un 500 sin detalles internos', async () => {
    const { created, put } = setup();
    created[0]!.failWith = new Error('detalle interno');
    const res = await put({ enabled: true });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('detalle interno');
  });

  it('cambiar de conexión con las espías encendidas apaga las anteriores y crea un gestor nuevo', async () => {
    const { app, created, put } = setup();
    await put({ enabled: true });
    expect(created).toHaveLength(1);

    const next = { endpoint: 'http://localhost:4567', region: 'eu-south-2' };
    const res = await app.inject({ method: 'PUT', url: '/api/connection', payload: next });
    expect(res.statusCode).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(created).toHaveLength(2);
    expect(created[0]!.disabled).toBe(1);
    expect(created[1]!.connection).toEqual(next);
    expect(created[1]!.disabled).toBe(0);
    expect((await app.inject({ method: 'GET', url: '/api/spies' })).json()).toEqual({
      enabled: false,
      spied: 0,
    });
  });

  it('cambiar de conexión con las espías apagadas no intenta borrar nada', async () => {
    const { app, created } = setup();
    await app.inject({
      method: 'PUT',
      url: '/api/connection',
      payload: { endpoint: 'http://localhost:4567', region: 'eu-south-2' },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(created).toHaveLength(2);
    expect(created[0]!.disabled).toBe(0);
  });

  it('cerrar la app con las espías encendidas las apaga', async () => {
    const { app, created, put } = setup();
    await put({ enabled: true });
    await app.close();
    expect(created[0]!.disabled).toBe(1);
  });

  it('cerrar la app con las espías apagadas no borra nada', async () => {
    const { app, created } = setup();
    await app.close();
    expect(created[0]!.disabled).toBe(0);
  });
});

describe('GET /api/queues/messages', () => {
  const QUEUE_ID = 'arn:aws:sqs:eu-west-3:222222222222:pedidos';
  const QUEUE_URL = 'http://sqs.eu-west-3.localhost:4599/222222222222/pedidos';
  const SPY_ID = 'arn:aws:sqs:eu-west-3:222222222222:pulse-spy-topic-t-abc123';
  const TOPIC_ID = 'arn:aws:sns:eu-west-3:222222222222:avisos';
  const graph: Graph = {
    nodes: [
      { id: QUEUE_ID, kind: 'queue', label: 'pedidos', resource: QUEUE_URL },
      {
        id: SPY_ID,
        kind: 'queue',
        label: 'espía',
        resource: 'http://sqs.eu-west-3.localhost:4599/222222222222/pulse-spy-topic-t-abc123',
      },
      { id: TOPIC_ID, kind: 'topic', label: 'avisos', resource: TOPIC_ID },
    ],
    edges: [],
  };
  const peeked: PeekedMessage[] = [
    {
      queue: QUEUE_ID,
      messageId: 'm1',
      body: '{"a":1}',
      sentAt: '2026-12-07T10:00:00.000Z',
      receiveCount: 1,
    },
    {
      queue: QUEUE_ID,
      messageId: 'm2',
      body: 'texto',
      sentAt: '2026-12-07T10:00:05.000Z',
      receiveCount: 0,
    },
  ];

  const setup = (read?: () => Promise<PeekedMessage[]>) => {
    const calls: { url: string; queue: string }[] = [];
    const app = buildApp(config, {
      logLevel: 'silent',
      discoverTopology: async () => ({ ...TOPOLOGY, graph }),
      queueMessages: async (_c, url, queue) => {
        calls.push({ url, queue });
        return read ? read() : peeked;
      },
    });
    const get = (query: string) =>
      app.inject({ method: 'GET', url: `/api/queues/messages${query}` });
    return { app, calls, get };
  };

  it('sin id responde 400', async () => {
    const { get, calls } = setup();
    expect((await get('')).statusCode).toBe(400);
    expect((await get('?id=')).statusCode).toBe(400);
    expect(calls).toEqual([]);
  });

  it('un id que no está en el grafo, que no es una cola o es una espía da 404 sin leer', async () => {
    const { get, calls } = setup();
    for (const id of ['arn:aws:sqs:eu-west-3:222222222222:otra', TOPIC_ID, SPY_ID]) {
      const res = await get(`?id=${encodeURIComponent(id)}`);
      expect(res.statusCode).toBe(404);
    }
    expect(calls).toEqual([]);
  });

  it('una cola válida responde 200 con QueueMessages, y lee con la URL del nodo', async () => {
    const { get, calls } = setup();
    const res = await get(`?id=${encodeURIComponent(QUEUE_ID)}&url=http://evil.example/q`);
    expect(res.statusCode).toBe(200);
    const body = QueueMessages.parse(res.json());
    expect(body.queue).toBe(QUEUE_ID);
    expect(body.total).toBe(2);
    expect(body.messages.map((m) => m.messageId)).toEqual(['m2', 'm1']);
    // Solo se usa lo que descubrió el backend, nunca lo que mande el navegador.
    expect(calls).toEqual([{ url: QUEUE_URL, queue: QUEUE_ID }]);
  });

  it('LocalStackUnreachableError responde 503', async () => {
    const { get } = setup(async () => {
      throw new LocalStackUnreachableError(new Error('ECONNREFUSED'));
    });
    const res = await get(`?id=${encodeURIComponent(QUEUE_ID)}`);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'No se puede conectar con LocalStack en http://localhost:4566',
    });
  });

  it('PeekUnavailableError responde 502 con su mensaje', async () => {
    const error = new PeekUnavailableError(404);
    const { get } = setup(async () => {
      throw error;
    });
    const res = await get(`?id=${encodeURIComponent(QUEUE_ID)}`);
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: error.message });
  });
});

describe('proyecto', () => {
  const NODES: Graph['nodes'] = [
    { id: 'arn:aws:sqs:sa-east-1:210987654321:envios-q', kind: 'queue', label: 'envios-q' },
    { id: 'arn:aws:sqs:sa-east-1:210987654321:otra-q', kind: 'queue', label: 'otra-q' },
  ];
  const BASE_TOPOLOGY: Topology = {
    graph: { nodes: NODES, edges: [] },
    issues: [],
    discoveredAt: '2026-12-08T10:00:00.000Z',
  };
  const load = (name: string, json: unknown) => loadProject(name, JSON.stringify(json));
  const getJson = async (app: ReturnType<typeof buildApp>, url: string) =>
    (await app.inject({ method: 'GET', url })).json();

  it('sin proyecto, GET /api/project dice que no hay ninguno', async () => {
    const app = buildApp(config, { logLevel: 'silent' });
    expect(await getJson(app, '/api/project')).toEqual({ name: null, configured: false });
  });

  it('un proyecto sin fichero da su nombre y configured false', async () => {
    const project = new ProjectState(loadProject('carpeta', null));
    const app = buildApp(config, { logLevel: 'silent', project });
    expect(await getJson(app, '/api/project')).toEqual({ name: 'carpeta', configured: false });
  });

  it('un fichero con aviso lo cuenta en el resumen', async () => {
    const project = new ProjectState(loadProject('carpeta', '{'));
    const app = buildApp(config, { logLevel: 'silent', project });
    const body = await getJson(app, '/api/project');
    expect(body).toMatchObject({ name: 'carpeta', configured: false });
    expect(body.issue).toMatch(/pulse\.config\.json/);
  });

  it('el resumen incluye la conexión que pide el fichero', async () => {
    const project = new ProjectState(
      load('carpeta', { name: 'Envíos', endpoint: 'http://localhost:4570', region: 'sa-east-1' }),
    );
    const app = buildApp(config, { logLevel: 'silent', project });
    expect(await getJson(app, '/api/project')).toEqual({
      name: 'Envíos',
      configured: true,
      connection: { endpoint: 'http://localhost:4570', region: 'sa-east-1' },
    });
  });

  it('el resumen incluye los escenarios guardados, y nada si la lista está vacía', async () => {
    const scenarios = [
      { name: 'Envío', steps: [{ action: 'sqs-send', target: 'envios-q', body: { id: 1 } }] },
    ];
    const project = new ProjectState(load('carpeta', { scenarios }));
    const app = buildApp(config, { logLevel: 'silent', project });
    expect(await getJson(app, '/api/project')).toEqual({
      name: 'carpeta',
      configured: true,
      scenarios,
    });
    project.set(load('carpeta', { scenarios: [] }));
    expect(await getJson(app, '/api/project')).toEqual({ name: 'carpeta', configured: true });
  });

  it('la topología pasa por el filtro y los dominios del proyecto', async () => {
    const project = new ProjectState(
      load('c', { include: ['envios-*'], groups: { Envíos: ['envios-*'] } }),
    );
    const app = buildApp(config, {
      logLevel: 'silent',
      project,
      discoverTopology: async () => BASE_TOPOLOGY,
    });
    const topology = (await getJson(app, '/api/topology')) as Topology;
    expect(topology.graph.nodes).toEqual([{ ...NODES[0], group: 'Envíos', groupSource: 'config' }]);
  });

  it('la topología incluye los nodos propios con su URL de salud y sus conexiones', async () => {
    const project = new ProjectState(
      load('c', {
        extraNodes: [{ id: 'api', health: 'http://localhost:8081/health#frag', group: 'Envíos' }],
        extraEdges: [{ source: 'api', target: 'envios-q' }],
      }),
    );
    const app = buildApp(config, {
      logLevel: 'silent',
      project,
      discoverTopology: async () => BASE_TOPOLOGY,
    });
    const topology = (await getJson(app, '/api/topology')) as Topology;
    expect(topology.graph.nodes.find((n) => n.id === 'pulse:node/api')).toEqual({
      id: 'pulse:node/api',
      kind: 'container',
      label: 'api',
      resource: 'http://localhost:8081/health',
      group: 'Envíos',
      groupSource: 'config',
    });
    expect(topology.graph.edges).toEqual([
      {
        id: `configured:pulse:node/api->${NODES[0]?.id}`,
        source: 'pulse:node/api',
        target: NODES[0]?.id,
        origin: 'configured',
      },
    ]);
  });

  it('el aviso del fichero sale entre los de la topología', async () => {
    const project = new ProjectState(loadProject('c', '{'));
    const app = buildApp(config, {
      logLevel: 'silent',
      project,
      discoverTopology: async () => BASE_TOPOLOGY,
    });
    const topology = (await getJson(app, '/api/topology')) as Topology;
    expect(topology.issues.map((i) => i.service)).toEqual(['pulse.config.json']);
    expect(topology.graph.nodes).toHaveLength(2);
  });

  it('un proyecto nuevo se nota sin reiniciar', async () => {
    const project = new ProjectState();
    const app = buildApp(config, {
      logLevel: 'silent',
      project,
      discoverTopology: async () => BASE_TOPOLOGY,
    });
    expect(((await getJson(app, '/api/topology')) as Topology).graph.nodes).toHaveLength(2);
    project.set(load('c', { include: ['otra-*'] }));
    expect(((await getJson(app, '/api/topology')) as Topology).graph.nodes).toHaveLength(1);
    expect(await getJson(app, '/api/project')).toMatchObject({ name: 'c', configured: true });
  });

  it('con un proyecto inicial con endpoint, la conexión de arranque es la del fichero', async () => {
    const project = new ProjectState(
      load('c', { endpoint: 'http://127.0.0.1:4570', region: 'eu-south-2' }),
    );
    const seen: Connection[] = [];
    const app = buildApp(config, {
      logLevel: 'silent',
      project,
      discoverTopology: async (c) => {
        seen.push(c);
        return BASE_TOPOLOGY;
      },
    });
    expect(await getJson(app, '/api/connection')).toEqual({
      endpoint: 'http://127.0.0.1:4570',
      region: 'eu-south-2',
    });
    await app.inject({ method: 'GET', url: '/api/topology' });
    expect(seen).toEqual([{ endpoint: 'http://127.0.0.1:4570', region: 'eu-south-2' }]);
  });

  it('un fichero solo con región completa el endpoint con el de arranque', async () => {
    const project = new ProjectState(load('c', { region: 'eu-south-2' }));
    const app = buildApp(config, { logLevel: 'silent', project });
    expect(await getJson(app, '/api/connection')).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'eu-south-2',
    });
  });

  it('un proyecto con otra conexión cambia la conexión activa', async () => {
    const project = new ProjectState(load('a', { name: 'a' }));
    const app = buildApp(config, { logLevel: 'silent', project });
    project.set(load('b', { endpoint: 'http://localhost:4570', region: 'ap-south-1' }));
    expect(await getJson(app, '/api/connection')).toEqual({
      endpoint: 'http://localhost:4570',
      region: 'ap-south-1',
    });
  });

  it('Recargar el mismo proyecto no pisa la conexión elegida después con PUT', async () => {
    const file = { endpoint: 'http://localhost:4570', region: 'ap-south-1' };
    const project = new ProjectState(load('p', file));
    const app = buildApp(config, { logLevel: 'silent', project });
    const put = await app.inject({
      method: 'PUT',
      url: '/api/connection',
      payload: { endpoint: 'http://localhost:4571', region: 'eu-south-2' },
    });
    expect(put.statusCode).toBe(200);
    project.set(load('p', { ...file, include: ['x-*'] }));
    expect(await getJson(app, '/api/connection')).toEqual({
      endpoint: 'http://localhost:4571',
      region: 'eu-south-2',
    });
  });

  it('un proyecto sin conexión no toca la conexión activa', async () => {
    const project = new ProjectState();
    const app = buildApp(config, { logLevel: 'silent', project });
    await app.inject({
      method: 'PUT',
      url: '/api/connection',
      payload: { endpoint: 'http://localhost:4571', region: 'eu-south-2' },
    });
    project.set(load('c', { include: ['a-*'] }));
    expect(await getJson(app, '/api/connection')).toEqual({
      endpoint: 'http://localhost:4571',
      region: 'eu-south-2',
    });
  });
});
