import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  describeRecent,
  loadRecent,
  MAX_RECENT,
  migrateRemembered,
  recentId,
  recentReducers,
  saveRecent,
} from './recent.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'pulse-recent-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const t0 = new Date('2026-12-09T10:00:00Z');
const t1 = new Date('2026-12-09T11:00:00Z');

describe('recentReducers', () => {
  it('abrir un proyecto lo pone el primero, sin repetirlo', () => {
    let list = recentReducers.touch([], 'C:\\a', t0);
    list = recentReducers.touch(list, 'C:\\b', t0);
    list = recentReducers.touch(list, 'C:\\a', t1);
    expect(list.map((e) => e.root)).toEqual(['C:\\a', 'C:\\b']);
    expect(list[0]?.openedAt).toBe(t1.toISOString());
  });

  it('se queda con los más recientes', () => {
    let list = recentReducers.touch([], 'p0', t0);
    for (let i = 1; i <= MAX_RECENT; i++) list = recentReducers.touch(list, `p${i}`, t0);
    expect(list).toHaveLength(MAX_RECENT);
    expect(list.map((e) => e.root)).not.toContain('p0');
  });

  it('busca y olvida por id, sin la ruta', () => {
    const list = recentReducers.touch(recentReducers.touch([], 'x', t0), 'y', t0);
    expect(recentReducers.find(list, recentId('x'))?.root).toBe('x');
    expect(recentReducers.forget(list, recentId('x')).map((e) => e.root)).toEqual(['y']);
    expect(recentReducers.find(list, '0000000000000000')).toBeUndefined();
  });

  it('el id es opaco y estable', () => {
    expect(recentId('C:\\proyectos\\urbanmove')).toMatch(/^[0-9a-f]{16}$/);
    expect(recentId('C:\\proyectos\\urbanmove')).toBe(recentId('C:\\proyectos\\urbanmove'));
  });
});

describe('en disco', () => {
  it('guarda y recupera la lista, y descarta lo que no vale', async () => {
    const file = path.join(dir, 'recent.json');
    await saveRecent(file, [{ root: 'C:\\a', openedAt: t0.toISOString() }]);
    expect(await loadRecent(file)).toEqual([{ root: 'C:\\a', openedAt: t0.toISOString() }]);
    const broken = path.join(dir, 'roto.json');
    await writeFile(broken, '{no es json');
    expect(await loadRecent(broken)).toEqual([]);
    const mixed = path.join(dir, 'mezcla.json');
    await writeFile(
      mixed,
      JSON.stringify([{ root: 'ok', openedAt: t0.toISOString() }, { root: 3 }]),
    );
    expect(await loadRecent(mixed)).toHaveLength(1);
    expect(await loadRecent(path.join(dir, 'no-existe.json'))).toEqual([]);
  });

  it('migra el proyecto recordado por versiones anteriores', async () => {
    const legacy = path.join(dir, 'project.json');
    await writeFile(legacy, JSON.stringify({ root: 'C:\\urbanmove' }));
    expect(await migrateRemembered(legacy, t0)).toEqual([
      { root: 'C:\\urbanmove', openedAt: t0.toISOString() },
    ]);
    await writeFile(legacy, '{}');
    expect(await migrateRemembered(legacy, t0)).toEqual([]);
  });

  it('describe cada proyecto sin la ruta absoluta', async () => {
    const parent = path.join(dir, 'proyectos');
    const withConfig = path.join(parent, 'urbanmove');
    const plain = path.join(parent, 'otro');
    await mkdir(withConfig, { recursive: true });
    await mkdir(plain, { recursive: true });
    await writeFile(path.join(withConfig, 'pulse.config.json'), '{}');
    const described = await describeRecent([
      { root: withConfig, openedAt: t0.toISOString() },
      { root: plain, openedAt: t0.toISOString() },
      { root: path.join(parent, 'borrado'), openedAt: t0.toISOString() },
    ]);
    expect(described).toEqual([
      expect.objectContaining({
        name: 'urbanmove',
        location: 'proyectos',
        available: true,
        configured: true,
      }),
      expect.objectContaining({ name: 'otro', available: true, configured: false }),
      expect.objectContaining({ name: 'borrado', available: false, configured: false }),
    ]);
    expect(JSON.stringify(described)).not.toContain(dir);
  });
});
