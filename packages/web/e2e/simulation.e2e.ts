import { expect, test, type Page } from '@playwright/test';

async function runFailureScenario(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Fallo controlado' }).click();
  await page.getByRole('button', { name: '2×' }).click();
  await page.getByRole('button', { name: 'Ejecutar flujo' }).click();
}

test('el fallo controlado acaba con el mensaje en la DLQ', async ({ page }) => {
  await page.goto('/');
  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await expect(dlq).toContainText('0 en cola');

  await runFailureScenario(page);

  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect(dlq).toContainText('1 en cola', { timeout: 15_000 });
  await expect(page.getByRole('group', { name: 'Servicio Historial' })).toContainText('3');
  await expect(page.getByRole('button', { name: 'Ejecutar flujo' })).toBeVisible();
});

test('el inspector muestra el mensaje que llegó a la DLQ', async ({ page }) => {
  await runFailureScenario(page);
  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await expect(dlq).toContainText('1 en cola', { timeout: 15_000 });

  await dlq.click();
  const inspector = page.getByRole('complementary', { name: 'Panel del proyecto' });
  await expect(inspector.getByRole('heading', { name: 'historial-dlq' })).toBeVisible();
  // El contenido de la pestaña interior (Entrada), dentro de la pestaña Detalle del panel.
  const entrada = inspector.getByRole('tabpanel', { name: 'Entrada' });
  await expect(entrada).toContainText('maxReceiveCount');
  await expect(entrada).toContainText('"type": "RideFinished"');

  await inspector.getByRole('tab', { name: 'Recurso' }).click();
  await expect(inspector.getByRole('tabpanel', { name: 'Recurso' })).toContainText(
    'Mensajes visibles',
  );
});

test('pulsar una fila de la ejecución vuelve a ese paso', async ({ page }) => {
  await runFailureScenario(page);
  const player = page.getByRole('toolbar', { name: 'Reproducción' });
  const log = page.getByRole('region', { name: /Ejecución/ });
  await expect(player.getByText('Paso 7 de 7')).toBeVisible({ timeout: 15_000 });

  await log.getByRole('button', { name: /App usuarios → Viajes/ }).click();

  await expect(player.getByText('Paso 1 de 7')).toBeVisible();
  await expect(
    page
      .getByRole('complementary', { name: 'Panel del proyecto' })
      .getByRole('heading', { name: 'Viajes' }),
  ).toBeVisible();
});

test('la línea de tiempo del reproductor salta a cualquier paso', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Fallo controlado' }).click();
  const player = page.getByRole('toolbar', { name: 'Reproducción' });
  await expect(player.getByText('Paso 0 de 7')).toBeVisible();

  const timeline = player.getByRole('group', { name: 'Línea de tiempo' });
  await timeline.getByRole('button', { name: /^Paso 7: historial-q → historial-dlq/ }).click();

  await expect(player.getByText('Paso 7 de 7')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Cola SQS historial-dlq' })).toContainText(
    '1 en cola',
  );
});

test('al ejecutar un flujo se atenúa lo que no participa', async ({ page }) => {
  await page.goto('/');
  const outside = page.getByRole('group', { name: 'Servicio Identidad' }).locator('> div');
  const inside = page.getByRole('group', { name: 'Servicio Reservas' }).locator('> div');
  await expect(outside).toHaveCSS('opacity', '1');

  await page.getByRole('button', { name: 'Paso a paso' }).click();

  await expect(outside).toHaveCSS('opacity', '0.45');
  await expect(inside).toHaveCSS('opacity', '1');
});

test('sin nada elegido, el panel del proyecto resume el recorrido', async ({ page }) => {
  await runFailureScenario(page);
  await expect(page.getByRole('toolbar', { name: 'Reproducción' })).toContainText('Paso 7 de 7', {
    timeout: 15_000,
  });
  await page.keyboard.press('Control+Alt+b');

  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  await expect(project.getByRole('heading', { name: 'Recorrido actual' })).toBeVisible();
  await expect(project.getByRole('region', { name: 'Último fallo' })).toContainText(
    'historial-q → historial-dlq',
  );

  await project
    .getByRole('region', { name: 'Recursos implicados' })
    .getByRole('button', { name: 'Viajes', exact: true })
    .click();
  await expect(project.getByRole('heading', { name: 'Viajes' })).toBeVisible();
});
