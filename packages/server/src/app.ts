import fastifyStatic from '@fastify/static';
import { Connection, type LocalStackHealth, type Topology } from '@pulse/shared';
import Fastify from 'fastify';
import { z } from 'zod';
import { parseLocalEndpoint, type Config } from './config.js';
import { createClients } from './discovery/clients.js';
import { createDiscoverers, discover, LocalStackUnreachableError } from './discovery/discover.js';
import { detectLocalStacks, probeLocalStack, type Probe } from './localstack/health.js';

export interface AppOptions {
  /** Carpeta con el front compilado. La usa la app de escritorio para servirlo todo desde aquí. */
  staticDir?: string;
  /** Nivel de log de Fastify. */
  logLevel?: 'silent' | 'error' | 'warn' | 'info';
  /** Descubrimiento de la topología. Por defecto, contra el LocalStack de la conexión activa. */
  discoverTopology?: (connection: Connection) => Promise<Topology>;
  /** Salud de un LocalStack. Por defecto, su `/_localstack/health`. */
  probe?: Probe;
}

/**
 * Descubre con clientes del SDK para la conexión activa. Se rehacen solo cuando la conexión
 * cambia: crear clientes cuesta poco, pero no tiene sentido hacerlo en cada petición.
 */
function defaultDiscovery(config: Config): (connection: Connection) => Promise<Topology> {
  let cached: { key: string; run: () => Promise<Topology> } | null = null;
  return (connection) => {
    const key = `${connection.endpoint}|${connection.region}`;
    if (cached?.key !== key) {
      const discoverers = createDiscoverers(createClients({ ...config, ...connection }));
      cached = { key, run: () => discover(discoverers) };
    }
    return cached.run();
  };
}

/** Métodos que no cambian nada: el navegador ya impide leer su respuesta desde otro origen. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const TestBody = z.object({ endpoint: z.string().max(200) });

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
  const app = Fastify({ logger: { level: options.logLevel ?? 'info' } });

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

  // A qué LocalStack se mira. Empieza con la configuración y cambia en marcha (ADR 0007).
  let connection: Connection = { endpoint: config.endpoint, region: config.region };
  const probe = options.probe ?? ((endpoint: string) => probeLocalStack(endpoint));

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
    try {
      // Principio 2: la misma regla que al arrancar. Nunca un endpoint que no sea local.
      connection = { ...parsed.data, endpoint: parseLocalEndpoint(parsed.data.endpoint) };
    } catch (error) {
      await reply.code(400).send({ error: (error as Error).message });
      return undefined;
    }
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

  const discoverTopology = options.discoverTopology ?? defaultDiscovery(config);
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
