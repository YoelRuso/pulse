import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp, CONTENT_SECURITY_POLICY } from './app.js';

const config = { endpoint: 'http://localhost:4566', region: 'us-east-1', port: 0 };

describe('API', () => {
  const app = buildApp(config, { logLevel: 'silent' });

  it('responde en /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('devuelve un grafo vacío mientras no hay descubrimiento', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/graph' });
    expect(res.json()).toEqual({ nodes: [], edges: [] });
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
