import Fastify from 'fastify';
import type { Graph } from '@pulse/shared';
import type { Config } from './config.js';

export function buildApp(config: Config) {
  const app = Fastify({ logger: { level: 'info' } });

  app.get('/api/health', async () => ({ status: 'ok', endpoint: config.endpoint }));

  // Provisional: el descubrimiento de la topología llega en el nivel 2.
  app.get('/api/graph', async (): Promise<Graph> => ({ nodes: [], edges: [] }));

  return app;
}
