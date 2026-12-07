import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Topology } from '@pulse/shared';
import { buildApp, CONTENT_SECURITY_POLICY } from './app.js';
import { LocalStackUnreachableError } from './discovery/discover.js';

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
