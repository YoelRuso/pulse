import { describe, expect, it } from 'vitest';
import { fetchSpies, setSpies } from './spiesClient.js';

const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('spiesClient', () => {
  it('lee el estado y lo valida', async () => {
    expect(await fetchSpies(reply(200, { enabled: true, spied: 2 }))).toEqual({
      enabled: true,
      spied: 2,
    });
    await expect(fetchSpies(reply(200, { enabled: 'sí' }))).rejects.toThrow('no se entiende');
  });

  it('manda la petición con el cuerpo esperado', async () => {
    let seen: { url: string; init: RequestInit | undefined } | null = null;
    const fetchFn = (async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ enabled: true, spied: 1 }));
    }) as typeof fetch;
    await setSpies(true, fetchFn);
    expect(seen).toMatchObject({ url: '/api/spies', init: { method: 'PUT' } });
    expect(JSON.parse(String((seen as { init: RequestInit } | null)?.init?.body))).toEqual({
      enabled: true,
    });
  });

  it('un error del backend llega con su mensaje', async () => {
    await expect(setSpies(true, reply(503, { error: 'LocalStack no responde' }))).rejects.toThrow(
      'LocalStack no responde',
    );
  });

  it('sin backend explica que no se puede hablar con él', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(fetchSpies(down)).rejects.toThrow('No se puede hablar con el backend');
  });
});
