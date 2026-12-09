import type { ServiceHealth } from '@pulse/shared';
import { describe, expect, it, vi } from 'vitest';
import { checkServices, healthTargets, httpHealthCheck } from './health.js';

/** Un fetch falso que responde con el código dado y cuenta si se cancela el cuerpo. */
function fakeFetch(status: number) {
  const cancel = vi.fn(async () => undefined);
  const calls: [string, RequestInit | undefined][] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    return { status, body: { cancel } } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetchFn, cancel, calls };
}

describe('httpHealthCheck', () => {
  it.each([200, 204, 299])('un %i es up con su código', async (code) => {
    const { fetchFn } = fakeFetch(code);
    expect(await httpHealthCheck(fetchFn)('http://localhost:8081/h')).toEqual({
      status: 'up',
      code,
    });
  });

  it.each([301, 302, 399, 400, 404, 500, 503])('un %i es down con su código', async (code) => {
    const { fetchFn } = fakeFetch(code);
    expect(await httpHealthCheck(fetchFn)('http://localhost:8081/h')).toEqual({
      status: 'down',
      code,
    });
  });

  it('un código inferior a 100 (redirección opaca) es down sin código', async () => {
    const { fetchFn } = fakeFetch(0);
    expect(await httpHealthCheck(fetchFn)('http://localhost:8081/h')).toEqual({ status: 'down' });
  });

  it('una excepción de red es unreachable', async () => {
    const fetchFn = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await httpHealthCheck(fetchFn)('http://localhost:1/h')).toEqual({
      status: 'unreachable',
    });
  });

  it('pide con GET, sin seguir redirecciones, con señal de tiempo y la URL dada', async () => {
    const { fetchFn, calls } = fakeFetch(200);
    await httpHealthCheck(fetchFn)('http://localhost:8081/actuator/health?x=1');
    const [url, init] = calls[0] ?? ['', undefined];
    expect(url).toBe('http://localhost:8081/actuator/health?x=1');
    expect(init?.method).toBe('GET');
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('cancela el cuerpo sin leerlo', async () => {
    const { fetchFn, cancel } = fakeFetch(200);
    await httpHealthCheck(fetchFn)('http://localhost:8081/h');
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('no falla si cancelar el cuerpo falla o si no hay cuerpo', async () => {
    const failing = (async () => ({
      status: 200,
      body: { cancel: () => Promise.reject(new Error('ya cerrado')) },
    })) as unknown as typeof fetch;
    expect(await httpHealthCheck(failing)('http://localhost/h')).toEqual({
      status: 'up',
      code: 200,
    });
    const bodyless = (async () => ({ status: 204, body: null })) as unknown as typeof fetch;
    expect(await httpHealthCheck(bodyless)('http://localhost/h')).toEqual({
      status: 'up',
      code: 204,
    });
  });

  it('un servicio que no contesta a tiempo es unreachable', async () => {
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
    expect(await httpHealthCheck(hanging, 20)('http://localhost:8081/h')).toEqual({
      status: 'unreachable',
    });
  });
});

describe('healthTargets', () => {
  it('sin configuración o sin nodos no hay nada que mirar', () => {
    expect(healthTargets(null)).toEqual([]);
    expect(healthTargets(undefined)).toEqual([]);
    expect(healthTargets({})).toEqual([]);
  });

  it('solo los nodos con URL de salud, por id de nodo y en orden', () => {
    expect(
      healthTargets({
        extraNodes: [
          { id: 'api', health: 'http://localhost:8081/h' },
          { id: 'sin-url' },
          { id: 'web', health: 'http://localhost:3000/' },
        ],
      }),
    ).toEqual([
      ['pulse:node/api', 'http://localhost:8081/h'],
      ['pulse:node/web', 'http://localhost:3000/'],
    ]);
  });
});

describe('checkServices', () => {
  it('sin objetivos devuelve un objeto vacío', async () => {
    expect(await checkServices([], async () => ({ status: 'up' }))).toEqual({});
  });

  it('pregunta a todos a la vez y devuelve la salud por id', async () => {
    const answers: Record<string, ServiceHealth> = {
      'http://localhost:1/h': { status: 'up', code: 200 },
      'http://localhost:2/h': { status: 'down', code: 503 },
      'http://localhost:3/h': { status: 'unreachable' },
    };
    let running = 0;
    let peak = 0;
    const result = await checkServices(
      [
        ['pulse:node/a', 'http://localhost:1/h'],
        ['pulse:node/b', 'http://localhost:2/h'],
        ['pulse:node/c', 'http://localhost:3/h'],
      ],
      async (url) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 5));
        running -= 1;
        return answers[url]!;
      },
    );
    expect(peak).toBe(3);
    expect(result).toEqual({
      'pulse:node/a': { status: 'up', code: 200 },
      'pulse:node/b': { status: 'down', code: 503 },
      'pulse:node/c': { status: 'unreachable' },
    });
  });
});
