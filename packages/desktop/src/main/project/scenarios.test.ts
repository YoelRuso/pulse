import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SavedScenario } from '@pulse/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoredScenarios } from './scenarios.js';

let base: string;
let root: string;
let dir: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-scenarios-'));
  root = path.join(base, 'proyecto');
  dir = path.join(base, 'datos', 'project-scenarios');
  await mkdir(root);
});
afterEach(() => rm(base, { recursive: true, force: true }));

const scenario = (name: string): SavedScenario => ({
  name,
  steps: [{ action: 'sqs-send', target: 'envios-q', body: { id: '{{runId}}' } }],
});

describe('StoredScenarios', () => {
  it('guarda los de cada proyecto por separado y fuera de su carpeta', async () => {
    const stored = new StoredScenarios(dir);
    expect(await stored.read(root)).toEqual([]);
    await stored.write(root, [scenario('a'), scenario('b')]);
    expect(await stored.read(root)).toEqual([scenario('a'), scenario('b')]);
    expect(await stored.read(path.join(base, 'otro'))).toEqual([]);
    expect(await readdir(root)).toEqual([]);
    // Sin restos del fichero temporal.
    expect(await readdir(dir)).toHaveLength(1);
  });

  it('guardar una lista vacía borra el fichero', async () => {
    const stored = new StoredScenarios(dir);
    await stored.write(root, [scenario('a')]);
    await stored.write(root, []);
    expect(await stored.read(root)).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it.each(['{', '[{"name":"a"}]'])('no pisa un fichero que no se entiende: %s', async (text) => {
    const stored = new StoredScenarios(dir);
    await stored.write(root, [scenario('a')]);
    const file = path.join(dir, (await readdir(dir))[0]!);
    await writeFile(file, text);
    await expect(stored.read(root)).rejects.toThrow();
    await expect(stored.write(root, [scenario('b')])).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(text);
  });
});
