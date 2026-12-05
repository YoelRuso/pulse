import { PROJECT_LIMITS } from '@pulse/shared';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectAccess, isInside } from './access.js';
import { MASK } from './secrets.js';

let base: string;
let root: string;
let project: ProjectAccess;

beforeAll(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-access-'));
  root = path.join(base, 'proyecto');
  await mkdir(path.join(root, 'src', 'handlers'), { recursive: true });
  await mkdir(path.join(root, '.git'));
  await mkdir(path.join(base, 'fuera'));
  await writeFile(path.join(base, 'fuera', 'secreto.txt'), 'no debería verse');
  await writeFile(path.join(root, 'src', 'app.ts'), 'export const x = 1;\n');
  await writeFile(path.join(root, 'src', 'handlers', 'pago.py'), 'def handler(): pass\n');
  await writeFile(path.join(root, 'README.md'), '# Proyecto\n');
  await writeFile(path.join(root, '.env'), 'TOKEN=abc123\n');
  await writeFile(path.join(root, 'tls.key'), 'clave');
  await writeFile(path.join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x00, 0x47]));
  await writeFile(
    path.join(root, 'grande.log'),
    Buffer.alloc(PROJECT_LIMITS.maxFileBytes + 1, 'a'),
  );
  // Una unión (enlace de carpeta) que apunta fuera del proyecto: en Windows no requiere permisos.
  await symlink(path.join(base, 'fuera'), path.join(root, 'atajo'), 'junction');
  project = await ProjectAccess.open(root);
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('isInside', () => {
  it('distingue dentro y fuera, también con prefijos parecidos', () => {
    expect(isInside(path.join('C:', 'p'), path.join('C:', 'p', 'a'))).toBe(true);
    expect(isInside(path.join('C:', 'p'), path.join('C:', 'p'))).toBe(true);
    expect(isInside(path.join('C:', 'p'), path.join('C:', 'p2'))).toBe(false);
    expect(isInside(path.join('C:', 'p'), path.join('C:', 'p', '..', 'q'))).toBe(false);
  });

  it.runIf(process.platform === 'win32')('en Windows no distingue mayúsculas', () => {
    expect(isInside('C:\\Proyecto', 'c:\\proyecto\\src')).toBe(true);
  });
});

describe('ProjectAccess.list', () => {
  it('lista carpetas primero, oculta .git y deja fuera el enlace que sale del proyecto', async () => {
    const { entries, truncated } = await project.list('');
    expect(entries.map((e) => e.name)).toEqual([
      'src',
      '.env',
      'grande.log',
      'logo.png',
      'README.md',
      'tls.key',
    ]);
    expect(truncated).toBe(false);
  });

  it('devuelve rutas relativas con /', async () => {
    const { entries } = await project.list('src');
    expect(entries.map((e) => e.path)).toEqual(['src/handlers', 'src/app.ts']);
  });
});

describe('ProjectAccess.read', () => {
  it('lee texto', async () => {
    expect(await project.read('src/app.ts')).toEqual({
      kind: 'text',
      content: 'export const x = 1;\n',
      masked: false,
    });
  });

  it('oculta los valores de .env', async () => {
    const result = await project.read('.env');
    expect(result).toEqual({ kind: 'text', content: `TOKEN=${MASK}\n`, masked: true });
  });

  it('no lee claves privadas', async () => {
    expect(await project.read('tls.key')).toEqual({ kind: 'secret' });
  });

  it('detecta binarios y archivos demasiado grandes', async () => {
    expect(await project.read('logo.png')).toEqual({ kind: 'binary' });
    expect(await project.read('grande.log')).toEqual({
      kind: 'too-large',
      size: PROJECT_LIMITS.maxFileBytes + 1,
    });
  });

  it.each([
    '../fuera/secreto.txt',
    'src/../../fuera/secreto.txt',
    '/etc/passwd',
    'C:/Windows/win.ini',
    // En Windows abriría el .env real con otro nombre.
    '.env::$DATA',
  ])('rechaza %j', async (rel) => {
    await expect(project.read(rel)).rejects.toThrow();
  });

  it('oculta también un .env al que se llega por un enlace con otro nombre', async (ctx) => {
    try {
      await symlink(path.join(root, '.env'), path.join(root, 'notas.txt'), 'file');
    } catch {
      // Windows sin modo de desarrollador no deja crear enlaces de archivo.
      ctx.skip();
    }
    const result = await project.read('notas.txt');
    expect(result).toEqual({ kind: 'text', content: `TOKEN=${MASK}\n`, masked: true });
  });

  it('no sigue un enlace que sale del proyecto', async () => {
    await expect(project.read('atajo/secreto.txt')).rejects.toThrow('fuera del proyecto');
    await expect(project.list('atajo')).rejects.toThrow('fuera del proyecto');
  });

  it('rechaza leer una carpeta como archivo', async () => {
    await expect(project.read('src')).rejects.toThrow();
  });
});
