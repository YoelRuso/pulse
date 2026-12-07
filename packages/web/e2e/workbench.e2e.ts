import { expect, test, type Page } from '@playwright/test';

const widthOf = (page: Page, panelId: string) =>
  page.getByTestId(panelId).evaluate((el) => el.getBoundingClientRect().width);

test('buscar un recurso y elegirlo muestra su detalle', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Recursos' })
    .click();

  const list = page.getByRole('region', { name: 'Recursos' });
  await list.getByLabel('Buscar recurso').fill('dlq');
  await expect(list.getByText('1 de 33 recursos')).toBeVisible();
  await list.getByRole('button', { name: /historial-dlq/ }).click();

  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  await expect(project.getByRole('tab', { name: 'Detalle' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(project.getByRole('heading', { name: 'historial-dlq' })).toBeVisible();
});

test('Ctrl+B pliega el panel izquierdo y el lienzo se ensancha', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Escenarios' })).toBeVisible();
  const before = await widthOf(page, 'main');

  await page.keyboard.press('Control+b');

  await expect.poll(() => widthOf(page, 'side')).toBe(0);
  expect(await widthOf(page, 'main')).toBeGreaterThan(before);
  // Plegado no deja controles invisibles en el orden del Tab ni para el lector de pantalla.
  await expect(page.getByRole('region', { name: 'Escenarios' })).toBeHidden();

  // Plegado se recuerda al recargar.
  await page.reload();
  await expect.poll(() => widthOf(page, 'side')).toBe(0);

  await page.keyboard.press('Control+b');
  await expect.poll(() => widthOf(page, 'side')).toBeGreaterThan(0);
});

test('el panel del proyecto empieza plegado y se abre al elegir un recurso', async ({ page }) => {
  await page.goto('/');
  await expect.poll(() => widthOf(page, 'project')).toBe(0);

  await page.getByRole('group', { name: 'Cola SQS historial-dlq' }).click();

  await expect.poll(() => widthOf(page, 'project')).toBeGreaterThan(0);
  await expect(
    page
      .getByRole('complementary', { name: 'Panel del proyecto' })
      .getByRole('heading', { name: 'historial-dlq' }),
  ).toBeVisible();
});

test('el riel derecho reabre el panel del proyecto plegado, en la vista elegida', async ({
  page,
}) => {
  await page.goto('/');
  await expect.poll(() => widthOf(page, 'project')).toBe(0);
  const rail = page.getByRole('navigation', { name: 'Panel del proyecto: vistas' });

  // Plegado, el riel sigue a la vista: es la forma de volver a abrirlo.
  await rail.getByRole('button', { name: 'Archivos' }).click();
  await expect.poll(() => widthOf(page, 'project')).toBeGreaterThan(0);
  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  await expect(project.getByRole('tab', { name: 'Archivos' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(rail.getByRole('button', { name: 'Archivos' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Otra vista cambia de pestaña sin cerrar; la vista abierta pliega el panel.
  await rail.getByRole('button', { name: 'Detalle' }).click();
  await expect(project.getByRole('tab', { name: 'Detalle' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await rail.getByRole('button', { name: 'Detalle' }).click();
  await expect.poll(() => widthOf(page, 'project')).toBe(0);
  await expect(rail.getByRole('button', { name: 'Detalle' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('el separador cambia el ancho con las flechas del teclado', async ({ page }) => {
  await page.goto('/');
  const before = await widthOf(page, 'side');

  await page.getByRole('separator', { name: 'Ancho del panel izquierdo' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');

  await expect.poll(() => widthOf(page, 'side')).toBeGreaterThan(before);
});

test('en la web, Archivos y Logs explican que necesitan la app de escritorio', async ({ page }) => {
  await page.goto('/');
  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  // Empieza plegado: se abre con el atajo.
  await page.keyboard.press('Control+Alt+b');

  await project.getByRole('tab', { name: 'Archivos' }).click();
  await expect(project.getByRole('tabpanel')).toContainText('Disponible en la app de escritorio');

  await project.getByRole('tab', { name: 'Logs' }).click();
  await expect(project.getByRole('tabpanel')).toContainText('Disponible en la app de escritorio');
});
