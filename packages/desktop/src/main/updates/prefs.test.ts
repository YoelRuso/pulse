import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadAuto, saveAuto } from './prefs.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'pulse-prefs-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('recuerda la elección; sin archivo o dañado, busca al abrir', async () => {
  const file = path.join(dir, 'updates.json');
  expect(await loadAuto(file)).toBe(true);
  await saveAuto(file, false);
  expect(await loadAuto(file)).toBe(false);
  await writeFile(file, '{"auto":"no"');
  expect(await loadAuto(file)).toBe(true);
});
