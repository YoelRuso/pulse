import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import path from 'node:path';

const desktopDir = path.resolve(import.meta.dirname, '..');
let app: ElectronApplication;

// Un solo arranque para todas las pruebas: la app es de instancia única y un segundo arranque
// mientras la anterior aún se cierra saldría sin abrir ventana.
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // En Linux de CI no hay sandbox de usuario para Chromium.
  const args = process.env.CI && process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'];
  app = await electron.launch({ args, cwd: desktopDir });
});

test.afterAll(async () => {
  await app.close();
});

test('la app de escritorio arranca y ejecuta el fallo controlado', async () => {
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');

  // El backend embebido sirve el front desde 127.0.0.1 en un puerto aleatorio.
  expect(page.url()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  expect(await page.evaluate(() => (window as { pulse?: { isDesktop: boolean } }).pulse)).toEqual(
    expect.objectContaining({ isDesktop: true }),
  );
  // Sin acceso a Node desde la ventana.
  expect(await page.evaluate(() => typeof (window as { require?: unknown }).require)).toBe(
    'undefined',
  );

  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await expect(dlq).toContainText('0 en cola');

  await page.getByRole('button', { name: 'Fallo controlado' }).click();
  await page.getByRole('button', { name: '2×' }).click();
  await page.getByRole('button', { name: 'Ejecutar flujo' }).click();

  await expect(dlq).toContainText('1 en cola', { timeout: 15_000 });
});

test('en el escritorio, Archivos pide abrir un proyecto', async () => {
  const page = await app.firstWindow();
  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });

  await project.getByRole('tab', { name: 'Archivos' }).click();

  await expect(project.getByRole('tabpanel')).toContainText('Abre la carpeta de un proyecto');
  await expect(project.getByRole('button', { name: /Abrir proyecto/ })).toBeDisabled();
});

test('la ventana no navega fuera de la app', async () => {
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  const origin = new URL(page.url()).origin;

  await page.evaluate(() => {
    // http y no https: se bloquea sin abrir el navegador del sistema.
    window.location.href = 'http://example.com/';
  });
  // Si el bloqueo fallara, la navegación a example.com se completaría dentro de este plazo.
  await expect(page.waitForURL(/example\.com/, { timeout: 3_000 })).rejects.toThrow();

  expect(new URL(page.url()).origin).toBe(origin);
});
