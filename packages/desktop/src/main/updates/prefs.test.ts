import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadPrefs, savePrefs } from './prefs.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'pulse-prefs-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('recuerda la elección; sin archivo o dañado, busca al abrir', async () => {
  const file = path.join(dir, 'updates.json');
  const factory = { auto: true, attempt: null };
  expect(await loadPrefs(file)).toEqual(factory);
  const saved = { auto: false, attempt: { from: '0.10.0', to: '0.10.1' } };
  await savePrefs(file, saved);
  expect(await loadPrefs(file)).toEqual(saved);
  await writeFile(file, '{"auto":"no"');
  expect(await loadPrefs(file)).toEqual(factory);
});
