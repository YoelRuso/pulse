import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp, loadConfig } from '@pulse/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listenOnRememberedPort, PORT_RANGE } from './port.js';

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'pulse-port-'));
  file = path.join(dir, 'port.json');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const failure = (code: string) => Object.assign(new Error(code), { code });

/** Un `listen` que falla en los puertos de `taken` y anota los que se prueban. */
function fake(taken: readonly number[] = [], code = 'EADDRINUSE') {
  const tried: number[] = [];
  const listen = async (port: number) => {
    tried.push(port);
    if (taken.includes(port)) throw failure(code);
  };
  return { tried, listen };
}
const save = (value: unknown) => writeFile(file, JSON.stringify(value));
const saved = async () => JSON.parse(await readFile(file, 'utf8')) as unknown;

describe('listenOnRememberedPort', () => {
  it('la primera vez elige uno de su rango, y después usa el mismo', async () => {
    const first = fake();
    await listenOnRememberedPort(file, first.listen);
    const port = first.tried[0]!;
    expect(port).toBeGreaterThanOrEqual(PORT_RANGE.min);
    expect(port).toBeLessThanOrEqual(PORT_RANGE.max);
    const second = fake();
    await listenOnRememberedPort(file, second.listen);
    expect(second.tried).toEqual([port]);
  });

  it('la primera vez se salta los ocupados y guarda el que sirve', async () => {
    const { tried, listen } = fake([21_000, 21_001]);
    let next = 21_000;
    await listenOnRememberedPort(file, listen, () => next++);
    expect(tried).toEqual([21_000, 21_001, 21_002]);
    expect(await saved()).toEqual({ port: 21_002 });
  });

  it.each(['EADDRINUSE', 'EACCES'])(
    'si el guardado falla con %s usa otro sin olvidarlo',
    async (c) => {
      await save({ port: 21_000 });
      const { tried, listen } = fake([21_000], c);
      await listenOnRememberedPort(file, listen);
      expect(tried).toEqual([21_000, 0]);
      expect(await saved()).toEqual({ port: 21_000 });
    },
  );

  it('otro error no se esconde', async () => {
    await save({ port: 21_000 });
    const { tried, listen } = fake([21_000], 'ENETDOWN');
    await expect(listenOnRememberedPort(file, listen)).rejects.toThrow('ENETDOWN');
    expect(tried).toEqual([21_000]);
  });

  it.each([{ port: 80 }, { port: '21000' }, {}, null])('no usa un guardado raro: %j', async (v) => {
    await save(v);
    const { tried, listen } = fake();
    await listenOnRememberedPort(file, listen, () => 22_000);
    expect(tried).toEqual([22_000]);
    expect(await saved()).toEqual({ port: 22_000 });
  });

  it('no cambia de puerto para siempre si el guardado no se puede leer ahora', async () => {
    // Una carpeta con ese nombre: existe y leerla falla, como un fichero bloqueado.
    await mkdir(file);
    const { tried, listen } = fake();
    await listenOnRememberedPort(file, listen);
    expect(tried).toEqual([0]);
  });

  it('un fichero a medias no vale: se elige otro', async () => {
    await writeFile(file, '{"po');
    const { tried, listen } = fake();
    await listenOnRememberedPort(file, listen, () => 22_000);
    expect(tried).toEqual([22_000]);
  });

  it('si ninguno sirve, decide el sistema y no se guarda nada', async () => {
    const { tried, listen } = fake([21_000]);
    await listenOnRememberedPort(file, listen, () => 21_000);
    expect(tried).toHaveLength(11);
    expect(tried.at(-1)).toBe(0);
    await expect(readFile(file)).rejects.toThrow();
  });

  it('arranca aunque no se pueda guardar', async () => {
    await listenOnRememberedPort(path.join(dir, 'no-existe', 'port.json'), fake().listen);
  });

  it('el backend de verdad vuelve a intentarlo en otro puerto si el suyo está ocupado', async () => {
    const other = await new Promise<Server>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => resolve(s));
    });
    const busy = (other.address() as { port: number }).port;
    const server = buildApp(loadConfig({}), { logLevel: 'silent' });
    try {
      const ports = [busy, 0];
      await listenOnRememberedPort(
        file,
        (port) => server.listen({ port, host: '127.0.0.1' }),
        () => ports.shift()!,
      );
      const { port } = server.server.address() as { port: number };
      expect(port).not.toBe(busy);
      expect((await fetch(`http://127.0.0.1:${port}/api/project`)).status).toBe(200);
    } finally {
      await server.close();
      other.close();
    }
  });
});
