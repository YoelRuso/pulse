import type { LocalStackHealth } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { detectLocalStacks, probeLocalStack } from './health.js';

const ENDPOINT = 'http://localhost:4566';

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('probeLocalStack', () => {
  it('devuelve la versión y los servicios activos, ordenados', async () => {
    const health = await probeLocalStack(
      ENDPOINT,
      respond(200, {
        version: '2026.10.3',
        edition: 'pro',
        services: { sqs: 'running', sns: 'available', ec2: 'disabled', s3: 'error' },
      }),
    );
    expect(health).toEqual({
      endpoint: ENDPOINT,
      reachable: true,
      version: '2026.10.3',
      edition: 'pro',
      services: ['sns', 'sqs'],
    });
  });

  it('sin respuesta, con error o con un cuerpo extraño, no está', async () => {
    const down = { endpoint: ENDPOINT, reachable: false, services: [] };
    const refused = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    expect(await probeLocalStack(ENDPOINT, refused)).toEqual(down);
    expect(await probeLocalStack(ENDPOINT, respond(500, {}))).toEqual(down);
    expect(await probeLocalStack(ENDPOINT, respond(200, { services: 'x' }))).toEqual(down);
  });

  it('pide la ruta de salud del endpoint sin seguir redirecciones', async () => {
    let asked = '';
    let redirect: string | undefined;
    const spy = (async (url: string, init?: RequestInit) => {
      asked = url;
      redirect = init?.redirect;
      return new Response('{}');
    }) as unknown as typeof fetch;
    await probeLocalStack(ENDPOINT, spy);
    expect(asked).toBe('http://localhost:4566/_localstack/health');
    expect(redirect).toBe('manual');
    // Un 302 no es un LocalStack válido.
    const moved = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://example.com' },
      })) as typeof fetch;
    expect(await probeLocalStack(ENDPOINT, moved)).toEqual({
      endpoint: ENDPOINT,
      reachable: false,
      services: [],
    });
  });
});

describe('detectLocalStacks', () => {
  it('devuelve solo los que responden', async () => {
    const probe = async (endpoint: string): Promise<LocalStackHealth> => ({
      endpoint,
      reachable: endpoint.endsWith('4567'),
      services: [],
    });
    const found = await detectLocalStacks(probe, [
      'http://localhost:4566',
      'http://localhost:4567',
    ]);
    expect(found.map((h) => h.endpoint)).toEqual(['http://localhost:4567']);
  });
});
