// La app recuerda las preferencias de la ventana entre arranques (ADR 0021).
import { expect, test, type Page } from '@playwright/test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp } from './launch.js';

let base: string;
test.beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-e2e-prefs-'));
  await mkdir(path.join(base, 'proyecto'));
});
test.afterEach(() => rm(base, { recursive: true, force: true }));

/** Abre la app, hace algo con ella y la cierra del todo. */
async function session(run: (page: Page) => Promise<void>) {
  const app = await launchApp({
    project: path.join(base, 'proyecto'),
    data: path.join(base, 'datos'),
  });
  try {
    await run(await app.firstWindow());
  } finally {
    await app.close();
  }
}
const live = (page: Page) => page.getByRole('button', { name: 'En vivo' });
const portOf = (page: Page) => Number(new URL(page.url()).port);

test('recuerda las preferencias al cerrar y abrir, también tras un arranque con el puerto ocupado', async () => {
  let port = 0;
  await session(async (page) => {
    await expect(live(page)).toHaveAttribute('aria-pressed', 'false');
    port = portOf(page);
    await live(page).click();
    await expect(live(page)).toHaveAttribute('aria-pressed', 'true');
  });
  expect(JSON.parse(await readFile(path.join(base, 'datos', 'port.json'), 'utf8'))).toEqual({
    port,
  });

  await session(async (page) => {
    expect(portOf(page)).toBe(port);
    await expect(live(page)).toHaveAttribute('aria-pressed', 'true');
  });

  // Otro programa tiene el puerto: la app arranca igual, sin las preferencias.
  const other = await new Promise<Server>((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server));
  });
  try {
    await session(async (page) => {
      await expect(live(page)).toHaveAttribute('aria-pressed', 'false');
      expect(portOf(page)).not.toBe(port);
    });
  } finally {
    await new Promise((resolve) => other.close(resolve));
  }

  await session(async (page) => {
    expect(portOf(page)).toBe(port);
    await expect(live(page)).toHaveAttribute('aria-pressed', 'true');
  });
});
