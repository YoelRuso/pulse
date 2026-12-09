import type { Connection } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { connectionApi, type ApiResult } from './connectionClient.js';
import { needsResync, syncConnection } from './useConnection.js';

const DEFAULT: Connection = { endpoint: 'http://localhost:4566', region: 'us-east-1' };
const SAVED: Connection = { endpoint: 'http://localhost:4567', region: 'eu-south-2' };

const ok = <T>(value: T): ApiResult<T> => ({ ok: true, value });
const fail = { ok: false as const, message: 'no' };

function fakeApi(get: ApiResult<Connection>, put: (c: Connection) => ApiResult<Connection>) {
  const puts: Connection[] = [];
  return {
    puts,
    api: {
      get: async () => get,
      put: async (c: Connection) => {
        puts.push(c);
        return put(c);
      },
    },
  };
}

describe('syncConnection', () => {
  it('sin conexión guardada usa la del backend', async () => {
    const { api, puts } = fakeApi(ok(DEFAULT), ok);
    expect(await syncConnection(null, api)).toEqual(DEFAULT);
    expect(puts).toEqual([]);
  });

  it('si la guardada es distinta, se la pide al backend', async () => {
    const { api, puts } = fakeApi(ok(DEFAULT), ok);
    expect(await syncConnection(SAVED, api)).toEqual(SAVED);
    expect(puts).toEqual([SAVED]);
  });

  it('si es la misma, no la vuelve a mandar', async () => {
    const { api, puts } = fakeApi(ok(SAVED), ok);
    expect(await syncConnection(SAVED, api)).toEqual(SAVED);
    expect(puts).toEqual([]);
  });

  it('si el backend rechaza la guardada, sigue con la suya', async () => {
    const { api } = fakeApi(ok(DEFAULT), () => fail);
    expect(await syncConnection(SAVED, api)).toEqual(DEFAULT);
  });

  it('sin backend no hay conexión', async () => {
    const { api } = fakeApi(fail, ok);
    expect(await syncConnection(SAVED, api)).toBeNull();
  });

  it('si el proyecto pide una conexión, no pisa al backend con la guardada', async () => {
    const asked: Connection = { endpoint: 'http://localhost:4570', region: 'ap-south-1' };
    const { api, puts } = fakeApi(ok(asked), ok);
    expect(await syncConnection(SAVED, api, asked)).toEqual(asked);
    expect(puts).toEqual([]);
  });

  it('con una pedida por el proyecto y sin guardada, usa la del backend', async () => {
    const { api, puts } = fakeApi(ok(DEFAULT), ok);
    expect(await syncConnection(null, api, DEFAULT)).toEqual(DEFAULT);
    expect(puts).toEqual([]);
  });

  it('con una pedida por el proyecto, sin backend no hay conexión', async () => {
    const { api } = fakeApi(fail, ok);
    expect(await syncConnection(SAVED, api, DEFAULT)).toBeNull();
  });
});

describe('connectionApi', () => {
  const respond =
    (status: number, body: unknown): typeof fetch =>
    async () =>
      new Response(JSON.stringify(body), { status });

  it('devuelve el mensaje de error del backend', async () => {
    const result = await connectionApi.put(
      SAVED,
      respond(400, { error: 'El endpoint debe apuntar a un LocalStack local' }),
    );
    expect(result).toEqual({
      ok: false,
      message: 'El endpoint debe apuntar a un LocalStack local',
    });
  });

  it('manda la conexión como JSON', async () => {
    let sent: RequestInit | undefined;
    const spy = (async (_url: string, init?: RequestInit) => {
      sent = init;
      return new Response(JSON.stringify(SAVED));
    }) as unknown as typeof fetch;
    expect(await connectionApi.put(SAVED, spy)).toEqual({ ok: true, value: SAVED });
    expect(sent?.method).toBe('PUT');
    expect(JSON.parse(String(sent?.body))).toEqual(SAVED);
  });

  it('valida lo que llega', async () => {
    const result = await connectionApi.detect(respond(200, [{ endpoint: 1 }]));
    expect(result.ok).toBe(false);
  });

  it('project: acepta un resumen válido, con y sin conexión', async () => {
    const withConnection = { name: 'tienda', configured: true, connection: SAVED };
    expect(await connectionApi.project(respond(200, withConnection))).toEqual({
      ok: true,
      value: withConnection,
    });
    const without = { name: null, configured: false };
    expect(await connectionApi.project(respond(200, without))).toEqual({
      ok: true,
      value: without,
    });
  });

  it('project: rechaza una respuesta con forma incorrecta', async () => {
    expect((await connectionApi.project(respond(200, { name: 3 }))).ok).toBe(false);
    expect(
      (
        await connectionApi.project(
          respond(200, { name: 'x', configured: true, connection: { endpoint: 1 } }),
        )
      ).ok,
    ).toBe(false);
  });

  it('project: pide /api/project', async () => {
    let url = '';
    const spy = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ name: 'x', configured: false }));
    }) as unknown as typeof fetch;
    await connectionApi.project(spy);
    expect(url).toBe('/api/project');
  });
});

describe('needsResync', () => {
  it('pide de nuevo la conexión si el backend mira otro LocalStack', () => {
    expect(needsResync('http://localhost:4566', SAVED, false)).toBe(true);
  });

  it('no hace nada si el backend mira el elegido', () => {
    expect(needsResync('http://localhost:4567', SAVED, false)).toBe(false);
  });

  it('no se cruza con un cambio de conexión en curso', () => {
    expect(needsResync('http://localhost:4566', SAVED, true)).toBe(false);
  });

  it('sin conexión elegida no hay nada que pedir', () => {
    expect(needsResync('http://localhost:4566', null, false)).toBe(false);
  });
});
