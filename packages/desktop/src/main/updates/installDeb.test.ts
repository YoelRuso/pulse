import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDeb } from './installDeb.js';

// Con un `pkexec` de mentira: aquí no se pide ninguna contraseña ni se instala nada.
describe.skipIf(process.platform === 'win32')('installDeb', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pulse-deb-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function fake(code: number): Promise<string> {
    const file = path.join(dir, 'pkexec');
    await writeFile(file, `#!/bin/sh\necho "$@" >> "${dir}/calls"\nexit ${code}\n`, {
      mode: 0o755,
    });
    return file;
  }

  it('instala el fichero descargado, y solo pide permiso una vez', async () => {
    await installDeb('/tmp/Pulse.deb', await fake(0));
    const calls = (await readFile(path.join(dir, 'calls'), 'utf8')).trim().split('\n');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^\/usr\/bin\/apt-get install -y .*\/tmp\/Pulse\.deb$/);
  });

  it.each([126, 127])('con %i no hubo permiso, y no insiste', async (code) => {
    await expect(installDeb('/a.deb', await fake(code))).rejects.toMatchObject({
      reason: 'permission',
    });
    expect((await readFile(path.join(dir, 'calls'), 'utf8')).trim().split('\n')).toHaveLength(1);
  });

  it('otro código, o un sistema sin pkexec, es un fallo', async () => {
    await expect(installDeb('/a.deb', await fake(100))).rejects.toMatchObject({ reason: 'failed' });
    await expect(installDeb('/a.deb', path.join(dir, 'no-existe'))).rejects.toMatchObject({
      reason: 'failed',
    });
  });
});
