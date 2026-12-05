import { expect, test } from '@playwright/test';

test('el fallo controlado acaba con el mensaje en la DLQ', async ({ page }) => {
  await page.goto('/');

  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await expect(dlq).toContainText('0 en cola');

  await page.getByRole('button', { name: 'Fallo controlado' }).click();
  await page.getByRole('button', { name: '2×' }).click();
  await page.getByRole('button', { name: 'Ejecutar flujo' }).click();

  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect(dlq).toContainText('1 en cola', { timeout: 15_000 });
  await expect(page.getByRole('group', { name: 'Servicio Historial' })).toContainText('3');
  await expect(page.getByRole('button', { name: 'Ejecutar flujo' })).toBeVisible();
});
