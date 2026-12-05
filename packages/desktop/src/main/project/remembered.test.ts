import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadRemembered, saveRemembered } from './remembered.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'pulse-remembered-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('proyecto recordado', () => {
  it('guarda y recupera la carpeta', async () => {
    const file = path.join(dir, 'project.json');
    await saveRemembered(file, 'C:\\proyectos\\urbanmove');
    expect(await loadRemembered(file)).toBe('C:\\proyectos\\urbanmove');
  });

  it('sin archivo, dañado o vacío no recuerda nada', async () => {
    expect(await loadRemembered(path.join(dir, 'no-existe.json'))).toBeNull();
    const broken = path.join(dir, 'roto.json');
    await writeFile(broken, '{no es json');
    expect(await loadRemembered(broken)).toBeNull();
    const cleared = path.join(dir, 'vacio.json');
    await saveRemembered(cleared, null);
    expect(await loadRemembered(cleared)).toBeNull();
  });
});
