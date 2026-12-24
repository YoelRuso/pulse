// «Acerca de Pulse» solo existe en la app de escritorio. Aquí se imita su puente (`window.pulse`)
// para recorrer una actualización entera sin publicar ninguna versión.
import { expect, test, type Page } from '@playwright/test';

async function openDesktop(page: Page, start: Record<string, unknown> = {}) {
  await page.addInitScript((initial) => {
    const next = {
      version: '0.10.1',
      notes: [
        { kind: 'heading', text: 'Añadido' },
        { kind: 'item', text: 'Una <b>novedad</b>' },
      ],
    };
    let status: Record<string, unknown> = {
      version: '0.10.0',
      supported: true,
      auto: true,
      phase: 'idle',
      next: null,
      percent: 0,
      error: null,
      ...initial,
    };
    if (status.phase === 'available') status.next = next;
    let listener: (status: unknown) => void = () => undefined;
    const set = (change: Record<string, unknown>) => {
      status = { ...status, ...change };
      listener(status);
      return Promise.resolve(status);
    };
    Object.assign(window, {
      pulse: {
        isDesktop: true,
        platform: 'linux',
        project: { current: async () => null, recent: async () => [] },
        updates: {
          status: async () => status,
          check: () => set({ phase: 'available', next }),
          download: () => {
            void set({ phase: 'downloading', percent: 40 });
            return new Promise((r) => setTimeout(() => r(set({ phase: 'ready' })), 600));
          },
          install: () => set({ error: 'No se instaló: hace falta tu permiso para hacerlo.' }),
          setAuto: (auto: boolean) => set({ auto }),
          onChange: (l: typeof listener) => {
            listener = l;
            return () => undefined;
          },
        },
      },
    });
  }, start);
  await page.goto('/');
}

test('una actualización, de buscarla a reiniciar', async ({ page }) => {
  await openDesktop(page);
  await page.getByRole('button', { name: 'Acerca de Pulse 0.10.0' }).click();
  const about = page.getByRole('dialog', { name: 'Acerca de Pulse' });
  await expect(about).toContainText('Versión 0.10.0');

  await about.getByRole('button', { name: 'Buscar actualizaciones' }).click();
  await expect(about.getByRole('status')).toHaveText('Hay una versión nueva: 0.10.1.');
  // Las notas se pintan como texto, nunca como HTML.
  await expect(about.getByRole('region', { name: 'Qué trae la 0.10.1' })).toContainText(
    'Una <b>novedad</b>',
  );

  await about.getByRole('button', { name: 'Descargar' }).click();
  await expect(about.getByRole('progressbar', { name: 'Descarga' })).toHaveAttribute('value', '40');
  await about.getByRole('button', { name: 'Reiniciar para actualizar' }).click();
  await expect(about.getByRole('alert')).toContainText('hace falta tu permiso');

  await about.getByRole('checkbox', { name: /al abrir Pulse/ }).uncheck();
  await expect(about.getByRole('checkbox', { name: /al abrir Pulse/ })).not.toBeChecked();
});

test('el aviso de una versión nueva es discreto y lleva al diálogo', async ({ page }) => {
  await openDesktop(page, { phase: 'available' });
  const about = page.getByRole('dialog', { name: 'Acerca de Pulse' });
  // Nada se abre solo.
  await expect(page.getByRole('button', { name: 'Hay una versión nueva: 0.10.1.' })).toBeVisible();
  await expect(about).toBeHidden();

  await page.getByRole('button', { name: /Ver la simulación/ }).click();
  await page.getByRole('button', { name: 'Acerca de Pulse: hay una versión nueva' }).click();
  await expect(about).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
});

test('en el navegador no hay «Acerca de»', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Herramientas' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Acerca de Pulse/ })).toHaveCount(0);
});
