import fastifyStatic from '@fastify/static';
import type { Graph } from '@pulse/shared';
import Fastify from 'fastify';
import type { Config } from './config.js';

export interface AppOptions {
  /** Carpeta con el front compilado. La usa la app de escritorio para servirlo todo desde aquí. */
  staticDir?: string;
  /** Nivel de log de Fastify. */
  logLevel?: 'silent' | 'error' | 'warn' | 'info';
}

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

export function buildApp(config: Config, options: AppOptions = {}) {
  const app = Fastify({ logger: { level: options.logLevel ?? 'info' } });

  // Contra DNS rebinding: una web maliciosa que resuelva su dominio a 127.0.0.1 llegaría con
  // su propio nombre en `Host`. Solo se atiende a quien llama por localhost.
  app.addHook('onRequest', async (request, reply) => {
    const host = hostnameOf(request.headers.host);
    if (!host || !ALLOWED_HOSTS.has(host)) {
      await reply.code(403).send({ error: 'Host no permitido' });
    }
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  app.get('/api/health', async () => ({ status: 'ok', endpoint: config.endpoint }));

  // Provisional: el descubrimiento de la topología llega en el nivel 2.
  app.get('/api/graph', async (): Promise<Graph> => ({ nodes: [], edges: [] }));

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
