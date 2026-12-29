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

test('«Por eventos» pone el bus en medio y deja elegir un tópico desde él', async ({ page }) => {
  await page.goto('/');
  const picker = page.getByRole('group', { name: 'Disposición' });
  await picker.getByRole('button', { name: 'Por eventos' }).click();
  const bus = page.getByRole('group', { name: 'Bus de eventos: 4 tópicos · 4 colas · 1 DLQ' });
  await expect(bus).toBeVisible();
  await expect(page.getByRole('list', { name: 'Leyenda' })).toBeVisible();

  // Las colas y los tópicos van dentro; los servicios, fuera y unidos al bus.
  await expect(page.getByRole('group', { name: 'Cola SQS historial-dlq' })).toHaveCount(0);
  await expect(
    page.getByRole('group', { name: 'Servicio Historial, dominio Viajes' }),
  ).toBeVisible();
  // Zonas: no se pliegan.
  await expect(picker.getByRole('button', { name: 'Plegar todo' })).toHaveCount(0);

  // Cada flecha dice qué eventos lleva. Al señalar un servicio se ve de dónde le llegan.
  await expect(page.getByText('RideFinished', { exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Servicio Disponibilidad, dominio Reservas' }).hover();
  const off = /opacity-/;
  await expect(bus.getByRole('button', { name: 'reservas-events' })).not.toHaveClass(off);
  await expect(bus.getByRole('button', { name: 'mantenimiento-events' })).not.toHaveClass(off);
  await expect(bus.getByRole('button', { name: 'viajes-events' })).toHaveClass(off);

  await bus.getByRole('button', { name: 'viajes-events' }).click();
  await expect(
    page
      .getByRole('complementary', { name: 'Panel del proyecto' })
      .getByRole('heading', { name: 'viajes-events' }),
  ).toBeVisible();
  // Elegir algo de dentro no lo despliega.
  await expect(bus).toBeVisible();

  // Una cola elegida en la lista no tiene nodo: se marca el bus, que es donde está.
  await page.getByRole('button', { name: 'Recursos', exact: true }).click();
  await page
    .getByRole('region', { name: 'Recursos' })
    .getByRole('button', { name: /historial-dlq/ })
    .click();
  await expect(bus.locator('.outline-soft')).toBeVisible();

  // Desplegado enseña los tópicos y las colas, y se recuerda al recargar.
  const dlq = page.getByRole('group', { name: 'Cola SQS historial-dlq' });
  await bus.getByRole('button', { name: 'Desplegar Bus de eventos' }).click();
  await expect(dlq).toBeVisible();
  await expect(page.getByRole('group', { name: 'Tópico SNS viajes-events' })).toBeVisible();
  await expect(bus).toHaveCount(0);
  await page.reload();
  await expect(dlq).toBeVisible();
  await dlq.click();
  await expect(
    page
      .getByRole('complementary', { name: 'Panel del proyecto' })
      .getByRole('heading', { name: 'historial-dlq' }),
  ).toBeVisible();
  // Con el teclado se ve qué cola tiene el foco.
  await page.keyboard.press('Shift+Tab');
  const focused = page.locator('.react-flow__node-busitem:focus-visible');
  await expect(focused).toHaveCSS('outline-style', 'solid');
  await page.getByRole('button', { name: 'Plegar Bus de eventos' }).click();

  await expect(bus).toBeVisible();
  await expect(dlq).toHaveCount(0);
  await picker.getByRole('button', { name: 'Por tipo' }).click();
  await expect(bus).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Leyenda' })).toHaveCount(0);
});
