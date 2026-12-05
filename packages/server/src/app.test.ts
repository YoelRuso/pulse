import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';

describe('API', () => {
  const app = buildApp({ endpoint: 'http://localhost:4566', region: 'us-east-1', port: 0 });

  it('responde en /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('devuelve un grafo vacío mientras no hay descubrimiento', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/graph' });
    expect(res.json()).toEqual({ nodes: [], edges: [] });
  });
});
