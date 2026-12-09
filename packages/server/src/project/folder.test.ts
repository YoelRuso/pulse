import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readProjectFolder } from './folder.js';

describe('readProjectFolder', () => {
  let root: string;
  let folder: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'pulse-project-'));
    folder = path.join(root, 'mi-proyecto');
    await mkdir(folder);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('sin fichero no hay configuración ni aviso, y el nombre es el de la carpeta', async () => {
    expect(await readProjectFolder(folder)).toEqual({ name: 'mi-proyecto', config: null });
  });

  it('una carpeta que no existe tampoco da aviso', async () => {
    expect(await readProjectFolder(path.join(root, 'no-existe'))).toEqual({
      name: 'no-existe',
      config: null,
    });
  });

  it('lee un fichero válido', async () => {
    await writeFile(
      path.join(folder, 'pulse.config.json'),
      JSON.stringify({ region: 'eu-west-3', include: ['a-*'] }),
    );
    expect(await readProjectFolder(folder)).toEqual({
      name: 'mi-proyecto',
      config: { region: 'eu-west-3', include: ['a-*'] },
    });
  });

  it('un fichero de más de 64 KiB da un aviso y no se usa', async () => {
    const big = JSON.stringify({ name: 'x'.repeat(64 * 1024) });
    await writeFile(path.join(folder, 'pulse.config.json'), big);
    const load = await readProjectFolder(folder);
    expect(load.config).toBeNull();
    expect(load.issue).toMatch(/64 KiB/);
  });

  it('un fichero con JSON inválido da un aviso', async () => {
    await writeFile(path.join(folder, 'pulse.config.json'), '{');
    const load = await readProjectFolder(folder);
    expect(load.config).toBeNull();
    expect(load.issue).toMatch(/JSON/);
  });

  it('si pulse.config.json es una carpeta se trata como si no hubiera fichero', async () => {
    await mkdir(path.join(folder, 'pulse.config.json'));
    expect(await readProjectFolder(folder)).toEqual({ name: 'mi-proyecto', config: null });
  });
});
