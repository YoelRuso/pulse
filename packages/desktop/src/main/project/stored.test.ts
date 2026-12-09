import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectAccess } from './access.js';
import { readProjectConfig } from './config.js';
import { configText, exportConfig, StoredConfigs } from './stored.js';

let base: string;
let root: string;
let configs: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-stored-'));
  root = path.join(base, 'proyecto');
  configs = path.join(base, 'datos', 'project-configs');
  await mkdir(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const config = { region: 'us-east-1', extraNodes: [{ id: 'api' }] };

describe('StoredConfigs', () => {
  it('guarda y lee la configuración de cada proyecto fuera de su carpeta', async () => {
    const stored = new StoredConfigs(configs);
    expect(await stored.read(root)).toBeNull();
    await stored.write(root, config);
    expect(await stored.read(root)).toEqual(config);
    expect(await readdir(root)).toEqual([]);
    await stored.remove(root);
    expect(await stored.read(root)).toBeNull();
  });

  it('una guardada que no es válida se ignora', async () => {
    const stored = new StoredConfigs(configs);
    await stored.write(root, config);
    const [file] = await readdir(configs);
    await writeFile(path.join(configs, file!), '{"desconocido": 1}');
    expect(await stored.read(root)).toBeNull();
  });
});

describe('readProjectConfig', () => {
  it('sin fichero en el proyecto usa la guardada en Pulse', async () => {
    const load = await readProjectConfig(await ProjectAccess.open(root), config);
    expect(load).toMatchObject({ source: 'pulse', config });
  });

  it('el fichero del proyecto manda', async () => {
    await writeFile(path.join(root, 'pulse.config.json'), '{"region":"eu-west-1"}');
    const load = await readProjectConfig(await ProjectAccess.open(root), config);
    expect(load).toMatchObject({ source: 'project', config: { region: 'eu-west-1' } });
  });

  it('la guardada pasa por la misma regla del endpoint local', async () => {
    const remote = { endpoint: 'https://sqs.eu-west-1.amazonaws.com' };
    const load = await readProjectConfig(await ProjectAccess.open(root), remote);
    expect(load).toMatchObject({ source: 'pulse', config: null });
    expect(load.issue).toBeDefined();
  });

  it('sin ninguna', async () => {
    const load = await readProjectConfig(await ProjectAccess.open(root));
    expect(load).toMatchObject({ source: null, config: null });
  });
});

describe('exportConfig', () => {
  const target = () => path.join(root, 'pulse.config.json');

  it('escribe pulse.config.json en la raíz', async () => {
    expect(await exportConfig(await ProjectAccess.open(root), config, false)).toBe('written');
    expect(await readFile(target(), 'utf8')).toBe(configText(config));
  });

  it('no sustituye uno que ya existe sin permiso', async () => {
    await writeFile(target(), '{"region":"eu-west-1"}');
    const access = await ProjectAccess.open(root);
    expect(await exportConfig(access, config, false)).toBe('exists');
    expect(await readFile(target(), 'utf8')).toBe('{"region":"eu-west-1"}');
    expect(await exportConfig(access, config, true)).toBe('written');
    expect(JSON.parse(await readFile(target(), 'utf8'))).toEqual(config);
  });

  it('no escribe a través de un enlace', async (ctx) => {
    const outside = path.join(base, 'fuera.json');
    await writeFile(outside, 'original');
    try {
      await symlink(outside, target(), 'file');
    } catch {
      ctx.skip(); // Windows sin permiso para crear enlaces.
    }
    await expect(exportConfig(await ProjectAccess.open(root), config, true)).rejects.toThrow();
    expect(await readFile(outside, 'utf8')).toBe('original');
  });
});
