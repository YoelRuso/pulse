import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectAccess } from './access.js';
import { readProjectConfig } from './config.js';

let base: string;

beforeAll(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-config-'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

async function open(folder: string, setup?: (root: string) => Promise<void>) {
  const root = path.join(base, folder);
  await mkdir(root);
  await setup?.(root);
  return ProjectAccess.open(root);
}

describe('readProjectConfig', () => {
  it('sin fichero devuelve el nombre de la carpeta y ninguna configuración', async () => {
    const project = await open('sin-fichero');
    expect(await readProjectConfig(project)).toEqual({
      name: 'sin-fichero',
      config: null,
      source: null,
    });
  });

  it('lee un fichero válido y usa el nombre del fichero', async () => {
    const project = await open('valido', (root) =>
      writeFile(path.join(root, 'pulse.config.json'), JSON.stringify({ name: 'Tienda Norte' })),
    );
    const load = await readProjectConfig(project);
    expect(load.name).toBe('Tienda Norte');
    expect(load.config).toMatchObject({ name: 'Tienda Norte' });
    expect(load.issue).toBeUndefined();
  });

  it('con JSON inválido avisa y no hay configuración', async () => {
    const project = await open('json-roto', (root) =>
      writeFile(path.join(root, 'pulse.config.json'), '{ esto no es json'),
    );
    const load = await readProjectConfig(project);
    expect(load.name).toBe('json-roto');
    expect(load.config).toBeNull();
    expect(load.issue).toEqual(expect.any(String));
  });

  it('si pulse.config.json es una carpeta, avisa de que no se puede abrir', async () => {
    const project = await open('es-carpeta', (root) => mkdir(path.join(root, 'pulse.config.json')));
    expect(await readProjectConfig(project)).toEqual({
      name: 'es-carpeta',
      config: null,
      issue: 'No se pudo leer pulse.config.json: no se puede abrir',
      source: 'project',
    });
  });

  it('rechaza un endpoint que no es local', async () => {
    const project = await open('endpoint-remoto', (root) =>
      writeFile(
        path.join(root, 'pulse.config.json'),
        JSON.stringify({ endpoint: 'http://example.com:4566' }),
      ),
    );
    const load = await readProjectConfig(project);
    expect(load.config).toBeNull();
    expect(load.issue).toMatch(/endpoint/i);
  });

  it('no lee un fichero demasiado grande', async () => {
    const project = await open('enorme', (root) =>
      writeFile(
        path.join(root, 'pulse.config.json'),
        JSON.stringify({ name: 'a'.repeat(70 * 1024) }),
      ),
    );
    const load = await readProjectConfig(project);
    expect(load.config).toBeNull();
    expect(load.issue).toEqual(expect.any(String));
  });

  it('no sigue un enlace que apunta fuera de la carpeta', async (ctx) => {
    const outside = path.join(base, 'fuera-enlace.json');
    await writeFile(outside, JSON.stringify({ name: 'Intruso' }));
    const root = path.join(base, 'con-enlace');
    await mkdir(root);
    try {
      await symlink(outside, path.join(root, 'pulse.config.json'), 'file');
    } catch {
      // Windows sin modo de desarrollador no deja crear enlaces de archivo.
      ctx.skip();
    }
    const project = await ProjectAccess.open(root);
    const load = await readProjectConfig(project);
    expect(load.name).toBe('con-enlace');
    expect(load.config).toBeNull();
    expect(load.issue).toBe('No se pudo leer pulse.config.json: no se puede abrir');
  });
});
