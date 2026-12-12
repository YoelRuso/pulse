import { expect, test } from '@playwright/test';

test('el selector cambia la disposición del lienzo y se recuerda al recargar', async ({ page }) => {
  await page.goto('/');
  const picker = page.getByRole('group', { name: 'Disposición' });
  const canvas = page.locator('.react-flow');
  const domainBox = canvas.getByText('Analítica', { exact: true });
  await expect(picker.getByRole('button', { name: 'Por tipo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(domainBox).toHaveCount(0);

  await picker.getByRole('button', { name: 'Por dominio' }).click();
  await expect(domainBox).toBeVisible();
  // Los recursos siguen ahí y se pueden seleccionar, aunque estén dentro de una caja.
  await page.getByRole('group', { name: 'Cola SQS historial-dlq' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Panel del proyecto' }).getByRole('heading', {
      name: 'historial-dlq',
    }),
  ).toBeVisible();

  await page.reload();
  await expect(picker.getByRole('button', { name: 'Por dominio' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(domainBox).toBeVisible();

  await picker.getByRole('button', { name: 'Por recorrido' }).click();
  await expect(domainBox).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Cola SQS historial-dlq' })).toBeVisible();
});

test('«Por servicio» empieza plegado, se despliega con un clic y se vuelve a plegar', async ({
  page,
}) => {
  await page.goto('/');
  const picker = page.getByRole('group', { name: 'Disposición' });
  await picker.getByRole('button', { name: 'Por servicio' }).click();
  const card = page.getByRole('group', { name: /^Historial plegado: .*DLQ/ });
  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await expect(card).toBeVisible();
  await expect(dlq).toHaveCount(0);

  await page.getByRole('button', { name: 'Desplegar Historial' }).click();
  await expect(dlq).toBeVisible();
  await expect(card).toHaveCount(0);

  // Con el teclado: tras desplegar, la cabecera puede quedar bajo el reproductor.
  await page.getByRole('button', { name: 'Plegar Historial' }).focus();
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await expect(dlq).toHaveCount(0);

  // Lo plegado se recuerda, y «Desplegar todo» lo abre todo.
  await page.reload();
  await expect(card).toBeVisible();
  await picker.getByRole('button', { name: 'Desplegar todo' }).click();
  await expect(dlq).toBeVisible();
});
