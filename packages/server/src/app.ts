import fastifyStatic from '@fastify/static';
import {
  Connection,
  HEARTBEAT_EVENT,
  HEARTBEAT_MS,
  type LiveEvent,
  type LocalStackHealth,
  type QueueStats,
  ActionGuard,
  ActionRequest,
  SpyRequest,
  type QueueMessages,
  type SpyStatus,
  type ActionResult,
  correlationKeys,
  type ProjectSummary,
  type Topology,
} from '@pulse/shared';
import Fastify from 'fastify';
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { parseLocalEndpoint, type Config } from './config.js';
import { createClients } from './discovery/clients.js';
import {
  ActionRejectedError,
  awsActionPorts,
  payloadOf,
  runAction,
  TargetNotFoundError,
} from './actions/run.js';
import {
  createDiscoverers,
  discover,
  isNetworkError,
  LocalStackUnreachableError,
} from './discovery/discover.js';
import { awsTagReader } from './discovery/tags.js';
import { LiveHub, type LiveHubOptions } from './live/hub.js';
import { collectQueueStats, translateQueueStats } from './live/queueStats.js';
import { detectLocalStacks, probeLocalStack, type Probe } from './localstack/health.js';
import {
  collectLambdaLogs,
  LambdaLogReader,
  LogCursor,
  type LambdaInvocation,
} from './trace/lambdaLogs.js';
import { awsSpyPorts, SpyManager } from './spies/manager.js';
import {
  collectPeek,
  peekQueue,
  PeekUnavailableError,
  translatePeek,
  type PeekedMessage,
} from './trace/peek.js';
import { toQueueMessages } from './trace/queueMessages.js';
import { isSpyName } from './spies/naming.js';
import { applyProject } from './project/apply.js';
import {
  checkServices,
  healthTargets,
  httpHealthCheck,
  type HealthCheck,
} from './project/health.js';
import { ProjectState, projectConnection, type ProjectLoad } from './project/state.js';
import type { CorrelationKeys } from './trace/envelope.js';

export interface AppOptions {
  /** Carpeta con el front compilado. La usa la app de escritorio para servirlo todo desde aquí. */
  staticDir?: string;
  /** Nivel de log de Fastify. */
  logLevel?: 'silent' | 'error' | 'warn' | 'info';
  /** Descubrimiento de la topología. Por defecto, contra el LocalStack de la conexión activa. */
  discoverTopology?: (connection: Connection) => Promise<Topology>;
  /** Salud de un LocalStack. Por defecto, su `/_localstack/health`. */
  probe?: Probe;
  /** Contadores de las colas para el modo En vivo. Por defecto, los atributos de SQS. */
  queueStats?: (connection: Connection) => Promise<Record<string, QueueStats>>;
  /** Mensajes de las colas para el recorrido en vivo (ADR 0010). Por defecto, sin consumirlos. */
  peek?: (connection: Connection) => Promise<PeekedMessage[]>;
  /** Invocaciones de Lambda leídas de sus logs (ADR 0010). Por defecto, de CloudWatch Logs. */
  invocations?: (connection: Connection) => Promise<LambdaInvocation[]>;
  /** Acción a petición del usuario (ADR 0009). Por defecto, contra LocalStack. */
  runAction?: (connection: Connection, request: ActionRequest) => Promise<ActionResult>;
  /** Mensajes de una cola, sin consumirlos. Por defecto, con el endpoint de desarrollo de LocalStack. */
  queueMessages?: (connection: Connection, url: string, queue: string) => Promise<PeekedMessage[]>;
  /** Colas espía de una conexión (ADR 0010). Por defecto, en su LocalStack. */
  spies?: (connection: Connection) => Spies;
  /** Ritmo del vigilante del modo En vivo (las pruebas lo aceleran). */
  live?: Pick<LiveHubOptions, 'statsMs' | 'topologyMs' | 'traceMs' | 'servicesMs'>;
  /** Ritmo del latido de `/api/events` (las pruebas lo aceleran). */
  heartbeatMs?: number;
  /**
   * El proyecto observado y su `pulse.config.json` (ADR 0013). Quien arranca el backend lo cambia
   * en marcha con `set`; nunca llega por HTTP.
   */
  project?: ProjectState;
  /** Salud de un servicio propio (ADR 0013). Por defecto, un GET a su URL local. */
  healthCheck?: HealthCheck;
}

export type Spies = Pick<SpyManager, 'status' | 'enable' | 'disable' | 'poll'>;

/** Lo que espera el cierre a que se borren las colas espía: la app de escritorio da 3 s. */
const SPY_CLEANUP_MS = 2500;

/** Ventanas que pueden escuchar `/api/events` a la vez. Pulse es de un usuario: sobra. */
export const MAX_EVENT_STREAMS = 8;

/**
 * Lecturas contra la conexión activa con clientes del SDK. Se rehacen solo cuando la conexión
 * cambia: crear clientes cuesta poco, pero no tiene sentido hacerlo en cada petición.
 */
function defaultSources(config: Config, keys: () => CorrelationKeys | undefined) {
  let cached: {
    key: string;
    topology: () => Promise<Topology>;
    queueStats: () => Promise<Record<string, QueueStats>>;
    peek: () => Promise<PeekedMessage[]>;
    invocations: () => Promise<LambdaInvocation[]>;
    runAction: (request: ActionRequest) => Promise<ActionResult>;
  } | null = null;
  const forConnection = (connection: Connection) => {
    const key = `${connection.endpoint}|${connection.region}`;
    if (cached?.key !== key) {
      const clients = createClients({ ...config, ...connection });
      const discoverers = createDiscoverers(clients);
      const readTags = awsTagReader(clients);
      cached = {
        key,
        topology: () => discover(discoverers, undefined, readTags),
        queueStats: async () => translateQueueStats(await collectQueueStats(clients.sqs)),
        peek: async () => translatePeek(await collectPeek(clients.sqs, connection.endpoint)),
        // Dónde se quedó la lectura y las invocaciones a medias: viven lo que viva la conexión.
        invocations: (() => {
          const cursor = new LogCursor();
          const reader = new LambdaLogReader({ correlationKeys: keys });
          return async () => reader.read(await collectLambdaLogs(clients.logs, cursor));
        })(),
        runAction: (request) => runAction(awsActionPorts(clients), request),
      };
    }
    return cached;
  };
  return {
    topology: (connection: Connection) => forConnection(connection).topology(),
    queueStats: (connection: Connection) => forConnection(connection).queueStats(),
    peek: (connection: Connection) => forConnection(connection).peek(),
    invocations: (connection: Connection) => forConnection(connection).invocations(),
    runAction: (connection: Connection, request: ActionRequest) =>
      forConnection(connection).runAction(request),
  };
}

const sameConnection = (a: Connection, b: Connection | undefined) =>
  b !== undefined && a.endpoint === b.endpoint && a.region === b.region;

/** Métodos que no cambian nada: el navegador ya impide leer su respuesta desde otro origen. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Límite del cuerpo de `POST /api/actions/run`. El mensaje puede ocupar 256 KiB, y al ir dentro
 * de un JSON cada carácter de control escapado ocupa más: se deja margen y el esquema decide.
 */
const SEND_BODY_LIMIT = 2 * 1024 * 1024;

/** Un error del AWS SDK con respuesta: LocalStack contestó y rechazó la petición. */
function rejectedBy(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('$metadata' in error)) return null;
  const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  if (status === undefined || status >= 500) return null;
  return (error as { name?: string }).name ?? 'Error';
}

const TestBody = z.object({ endpoint: z.string().max(200) });

/** `GET /api/queues/messages?id=<ARN de la cola>`. */
const QueueQuery = z.object({ id: z.string().min(1).max(2048) });

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Política de contenido para el front servido desde aquí. Solo recursos propios; los estilos en
 * línea hacen falta porque React Flow posiciona los nodos con `style`, y `data:` para fuentes e
 * imágenes pequeñas que Vite incrusta.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** El nombre de host de la cabecera `Host`, sin puerto. */
function hostnameOf(host: string | undefined): string | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/** El nombre de host de la cabecera `Origin`. `null` (iframe aislado, `file:`) no tiene. */
function originHostname(origin: string): string {
  try {
    return new URL(origin).hostname;
  } catch {
    return '';
  }
}

export function buildApp(config: Config, options: AppOptions = {}) {
  const app = Fastify({
    logger: { level: options.logLevel ?? 'info' },
    // Al cerrar se cortan todas las conexiones, no solo las ociosas: una ventana que aún escucha
    // `/api/events` o una petición a medias no deben retener la salida (la app de escritorio
    // espera a este cierre para terminar).
    forceCloseConnections: true,
  });

  // Contra DNS rebinding: una web maliciosa que resuelva su dominio a 127.0.0.1 llegaría con
  // su propio nombre en `Host`. Solo se atiende a quien llama por localhost.
  app.addHook('onRequest', async (request, reply) => {
    const host = hostnameOf(request.headers.host);
    if (!host || !ALLOWED_HOSTS.has(host)) {
      await reply.code(403).send({ error: 'Host no permitido' });
      return reply;
    }
    // Contra CSRF: una web cualquiera puede mandar peticiones a 127.0.0.1 desde el navegador del
    // usuario. Las que cambian algo solo se aceptan si vienen de un origen local (el front).
    const origin = request.headers.origin;
    if (!SAFE_METHODS.has(request.method) && origin !== undefined) {
      if (!ALLOWED_HOSTS.has(originHostname(origin))) {
        await reply.code(403).send({ error: 'Origen no permitido' });
        return reply;
      }
    }
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  // Un fallo inesperado se queda en el log: su mensaje puede llevar rutas o detalles de LocalStack
  // que la ventana no necesita. Los errores de petición (4xx) sí se explican.
  app.setErrorHandler(async (error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: error.message });
    request.log.error(error);
    return reply.code(status).send({ error: 'Error interno de Pulse' });
  });

  // El proyecto observado (ADR 0013). Lo que pide su fichero se aplica a lo descubierto.
  const project = options.project ?? new ProjectState();
  const startup: Connection = { endpoint: config.endpoint, region: config.region };
  const keysOf = (load: ProjectLoad | null) => {
    const path = load?.config?.correlationIdPath;
    return path === undefined ? undefined : correlationKeys(path);
  };
  let keys = keysOf(project.get());

  // A qué LocalStack se mira. Empieza con la del proyecto o la de arranque, y cambia en marcha
  // (ADR 0007).
  let connection: Connection = projectConnection(project.get()?.config, startup) ?? startup;
  const probe = options.probe ?? ((endpoint: string) => probeLocalStack(endpoint));
  // Las colas espía son de una conexión: al cambiarla se borran las del LocalStack anterior.
  const makeSpies =
    options.spies ??
    ((c: Connection) => new SpyManager(awsSpyPorts(createClients({ ...config, ...c }))));
  let spies = makeSpies(connection);
  const dropSpies = (old: Spies) => {
    if (!old.status().enabled) return Promise.resolve();
    return old.disable().then(
      () => undefined,
      (error: unknown) => app.log.warn({ err: error }, 'No se pudieron borrar las colas espía'),
    );
  };

  /** Pasa a mirar otro LocalStack: las espías del anterior se borran y el vigilante empieza de cero. */
  const switchConnection = (next: Connection) => {
    connection = next;
    void dropSpies(spies);
    spies = makeSpies(connection);
    // Quien escucha en vivo pasa a ver el LocalStack nuevo sin reconectar.
    hub.reset();
  };

  app.get('/api/health', async () => ({ status: 'ok', endpoint: connection.endpoint }));

  app.get('/api/connection', async (): Promise<Connection> => connection);

  app.put('/api/connection', async (request, reply): Promise<Connection | undefined> => {
    const parsed = Connection.safeParse(request.body);
    if (!parsed.success) {
      await reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Conexión no válida' });
      return undefined;
    }
    let next: Connection;
    try {
      // Principio 2: la misma regla que al arrancar. Nunca un endpoint que no sea local.
      next = { ...parsed.data, endpoint: parseLocalEndpoint(parsed.data.endpoint) };
    } catch (error) {
      await reply.code(400).send({ error: (error as Error).message });
      return undefined;
    }
    switchConnection(next);
    request.log.info({ endpoint: connection.endpoint, region: connection.region }, 'Conexión');
    return connection;
  });

  app.post(
    '/api/connection/test',
    async (request, reply): Promise<LocalStackHealth | undefined> => {
      const parsed = TestBody.safeParse(request.body);
      let endpoint: string;
      try {
        if (!parsed.success) throw new Error('Falta el endpoint');
        endpoint = parseLocalEndpoint(parsed.data.endpoint);
      } catch (error) {
        await reply.code(400).send({ error: (error as Error).message });
        return undefined;
      }
      return probe(endpoint);
    },
  );

  app.get('/api/connection/detect', async (): Promise<LocalStackHealth[]> =>
    detectLocalStacks(probe),
  );

  const defaults = defaultSources(config, () => keys);
  const discovered = options.discoverTopology ?? defaults.topology;
  const discoverTopology = async (c: Connection) =>
    applyProject(await discovered(c), project.get());
  app.get('/api/topology', async (_request, reply): Promise<Topology | undefined> => {
    try {
      return await discoverTopology(connection);
    } catch (error) {
      if (!(error instanceof LocalStackUnreachableError)) throw error;
      // No es un fallo de Pulse: LocalStack está apagado o en otro sitio. El front lo explica.
      await reply
        .code(503)
        .send({ error: `No se puede conectar con LocalStack en ${connection.endpoint}` });
      return undefined;
    }
  });

  const healthCheck = options.healthCheck ?? httpHealthCheck();

  // Modo En vivo (ADR 0008): un solo vigilante para todas las ventanas, que solo pregunta a
  // LocalStack mientras alguna escucha. Solo lee: ni recibe ni borra mensajes.
  const hub = new LiveHub(
    {
      topology: discoverTopology,
      queueStats: options.queueStats ?? defaults.queueStats,
      peek: options.peek ?? defaults.peek,
      invocations: options.invocations ?? defaults.invocations,
      spied: (_connection, graph) =>
        spies.status().enabled ? spies.poll(graph) : Promise.resolve(null),
      services: () => checkServices(healthTargets(project.get()?.config), healthCheck),
    },
    () => connection,
    {
      ...options.live,
      onError: (error) => app.log.warn({ err: error }, 'Lectura en vivo'),
      correlationKeys: () => keys,
    },
  );

  // Al abrir otro proyecto o recargar el suyo. Su conexión solo se aplica si cambia: si no,
  // Recargar desharía la que el usuario eligió después en el panel.
  const unsubscribeProject = project.subscribe((next, previous) => {
    keys = keysOf(next);
    const wanted = projectConnection(next?.config, startup);
    const before = projectConnection(previous?.config, startup);
    if (next?.issue !== undefined)
      app.log.warn({ issue: next.issue }, 'Configuración del proyecto');
    if (wanted && !sameConnection(wanted, before)) {
      switchConnection(wanted);
      app.log.info({ endpoint: wanted.endpoint, region: wanted.region }, 'Conexión del proyecto');
      return;
    }
    // El filtro, los dominios o la correlación pueden haber cambiado: se vuelve a mirar todo.
    hub.reset();
  });

  app.get('/api/project', async (): Promise<ProjectSummary> => {
    const load = project.get();
    const wanted = projectConnection(load?.config, startup);
    return {
      name: load?.name ?? null,
      configured: Boolean(load?.config),
      ...(wanted ? { connection: wanted } : {}),
      ...(load?.config?.scenarios?.length ? { scenarios: load.config.scenarios } : {}),
      ...(load?.issue !== undefined ? { issue: load.issue } : {}),
    };
  });
  const streams = new Set<ServerResponse>();

  app.get('/api/events', async (request, reply) => {
    if (streams.size >= MAX_EVENT_STREAMS) {
      return reply.code(503).send({ error: 'Hay demasiadas ventanas escuchando a la vez' });
    }
    // Respuesta que no termina: se escribe a mano, así que las cabeceras de `onSend` también.
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'X-Content-Type-Options': 'nosniff',
    });
    // Si se corta, el navegador vuelve a intentarlo a los 3 s.
    res.write('retry: 3000\n\n');
    streams.add(res);
    const send = (event: LiveEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const unsubscribe = hub.subscribe(send);
    // El latido evita que nada corte la conexión por estar callada, y le dice al front que el
    // canal sigue vivo.
    const heartbeat = setInterval(
      () => res.write(`event: ${HEARTBEAT_EVENT}\ndata: {}\n\n`),
      options.heartbeatMs ?? HEARTBEAT_MS,
    );
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      streams.delete(res);
    });
  });

  // Colas espía (ADR 0010): crean recursos en LocalStack, así que solo cuando el usuario las
  // enciende. El hook `onRequest` ya exige `Host` y `Origin` locales.
  // Mensajes de una cola para el detalle del recurso. Solo de una cola que está en la arquitectura
  // descubierta: la URL que se pide es la que dio LocalStack, no la que manda el navegador.
  const readQueue =
    options.queueMessages ??
    (async (c: Connection, url: string, queue: string) =>
      translatePeek([await peekQueue(c.endpoint, url, queue)]));
  app.get('/api/queues/messages', async (request, reply): Promise<QueueMessages | undefined> => {
    const parsed = QueueQuery.safeParse(request.query);
    if (!parsed.success) {
      await reply.code(400).send({ error: 'Falta la cola' });
      return undefined;
    }
    try {
      const graph = hub.currentGraph ?? (await discoverTopology(connection)).graph;
      const node = graph.nodes.find((n) => n.id === parsed.data.id && n.kind === 'queue');
      if (!node?.resource || isSpyName(node.resource)) {
        await reply.code(404).send({ error: 'Esa cola no está en la arquitectura descubierta' });
        return undefined;
      }
      return toQueueMessages(node.id, await readQueue(connection, node.resource, node.id));
    } catch (error) {
      if (error instanceof PeekUnavailableError) {
        await reply.code(502).send({ error: error.message });
        return undefined;
      }
      if (error instanceof LocalStackUnreachableError || isNetworkError(error)) {
        await reply
          .code(503)
          .send({ error: `No se puede conectar con LocalStack en ${connection.endpoint}` });
        return undefined;
      }
      throw error;
    }
  });

  app.get('/api/spies', async (): Promise<SpyStatus> => spies.status());

  app.put('/api/spies', async (request, reply): Promise<SpyStatus | undefined> => {
    const parsed = SpyRequest.safeParse(request.body);
    if (!parsed.success) {
      await reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Petición no válida' });
      return undefined;
    }
    const current = spies;
    try {
      if (!parsed.data.enabled) return await current.disable();
      const graph = hub.currentGraph ?? (await discoverTopology(connection)).graph;
      const status = await current.enable(graph);
      // La conexión cambió mientras se creaban: no se dejan en el LocalStack anterior.
      if (current !== spies) {
        await dropSpies(current);
        return spies.status();
      }
      request.log.info({ spied: status.spied }, 'Colas espía encendidas');
      return status;
    } catch (error) {
      if (error instanceof LocalStackUnreachableError || isNetworkError(error)) {
        await reply
          .code(503)
          .send({ error: `No se puede conectar con LocalStack en ${connection.endpoint}` });
        return undefined;
      }
      const rejected = rejectedBy(error);
      if (rejected) {
        await reply.code(400).send({ error: `LocalStack ha rechazado la petición (${rejected})` });
        return undefined;
      }
      throw error;
    }
  });

  // Acciones (ADR 0009): solo cuando el usuario pulsa el botón, y solo sobre lo que existe. El hook
  // `onRequest` ya exige `Host` y `Origin` locales; aquí se valida el cuerpo y el destino.
  const run = options.runAction ?? defaults.runAction;
  let sending = false;
  app.post(
    '/api/actions/run',
    { bodyLimit: SEND_BODY_LIMIT },
    async (request, reply): Promise<ActionResult | undefined> => {
      const parsed = ActionRequest.safeParse(request.body);
      if (!parsed.success) {
        await reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Envío no válido' });
        return undefined;
      }
      const guard = ActionGuard.safeParse(request.body);
      if (!guard.success) {
        await reply.code(400).send({ error: 'La conexión de la acción no es válida' });
        return undefined;
      }
      const wanted = guard.data.connection;
      if (
        wanted &&
        (wanted.endpoint !== connection.endpoint || wanted.region !== connection.region)
      ) {
        await reply
          .code(409)
          .send({ error: 'Pulse ha cambiado de LocalStack: la acción no se ha lanzado' });
        return undefined;
      }
      // Una acción cada vez: un doble clic no manda dos mensajes ni invoca dos veces.
      if (sending) {
        await reply.code(409).send({ error: 'Ya hay una acción en curso' });
        return undefined;
      }
      sending = true;
      const { action, target } = parsed.data;
      try {
        const result = await run(connection, parsed.data);
        // El contenido no va al log: puede llevar datos de prueba que no son de nadie más.
        request.log.info(
          { action, target, bytes: Buffer.byteLength(payloadOf(parsed.data)), id: result.id },
          'Acción lanzada',
        );
        return result;
      } catch (error) {
        if (error instanceof ActionRejectedError) {
          await reply.code(400).send({ error: error.message });
          return undefined;
        }
        if (error instanceof TargetNotFoundError) {
          await reply.code(404).send({ error: error.message });
          return undefined;
        }
        if (error instanceof LocalStackUnreachableError || isNetworkError(error)) {
          await reply
            .code(503)
            .send({ error: `No se puede conectar con LocalStack en ${connection.endpoint}` });
          return undefined;
        }
        const rejected = rejectedBy(error);
        if (rejected) {
          await reply.code(400).send({ error: `LocalStack ha rechazado la acción (${rejected})` });
          return undefined;
        }
        throw error;
      } finally {
        sending = false;
      }
    },
  );

  // Las respuestas abiertas no dejarían cerrar el servidor.
  app.addHook('preClose', async () => {
    // El proyecto lo crea quien arranca el backend y puede vivir más que él.
    unsubscribeProject();
    hub.stop();
    for (const res of streams) res.end();
    // Lo que Pulse creó no se queda en LocalStack. Sin esperar de más: si no responde, la próxima
    // vez que se enciendan se barre lo que quedara.
    await Promise.race([
      dropSpies(spies),
      new Promise((resolve) => setTimeout(resolve, SPY_CLEANUP_MS).unref()),
    ]);
  });

  if (options.staticDir) {
    app.register(fastifyStatic, { root: options.staticDir, wildcard: false });
    // El front es una sola página: cualquier ruta que no sea de la API devuelve index.html.
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'No encontrado' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
