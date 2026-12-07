// Modo En vivo con el backend simulado: Playwright responde a `/api/topology`, así la prueba no
// necesita LocalStack (como en la CI).
import { expect, test, type Page } from '@playwright/test';

const arn = (service: string, resource: string) =>
  `arn:aws:${service}:eu-south-2:123456789012:${resource}`;

const TOPOLOGY = {
  graph: {
    nodes: [
      { id: arn('sns', 'pedidos'), kind: 'topic', label: 'pedidos', subtitle: 'Tópico estándar' },
      { id: arn('sqs', 'pedidos-cola'), kind: 'queue', label: 'pedidos-cola' },
      { id: arn('sqs', 'pedidos-fallidos'), kind: 'queue', label: 'pedidos-fallidos', dlq: true },
      { id: arn('lambda', 'function:procesar'), kind: 'lambda', label: 'procesar' },
    ],
    edges: [
      [arn('sns', 'pedidos'), arn('sqs', 'pedidos-cola')],
      [arn('sqs', 'pedidos-cola'), arn('sqs', 'pedidos-fallidos')],
      [arn('sqs', 'pedidos-cola'), arn('lambda', 'function:procesar')],
    ].map(([source, target]) => ({
      id: `${source} -> ${target}`,
      source,
      target,
      origin: 'discovered',
    })),
  },
  issues: [] as { service: string; message: string }[],
  discoveredAt: '2026-12-07T10:00:00.000Z',
};

async function goLive(page: Page) {
  await page.goto('/');
  await page
    .getByRole('group', { name: 'Origen de los datos' })
    .getByRole('button', { name: 'En vivo' })
    .click();
}

test('En vivo pinta la arquitectura descubierta, sin escenarios', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);

  await expect(page.getByText('4 recursos · 3 conexiones')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Tópico SNS pedidos' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Cola SQS pedidos-fallidos' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'descubierta' })).toBeVisible();

  // Sin escenarios: la vista desaparece de la barra y el panel muestra los recursos.
  const tools = page.getByRole('navigation', { name: 'Herramientas' });
  await expect(tools.getByRole('button', { name: 'Escenarios' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Recursos' })).toBeVisible();

  // El modo se recuerda al recargar, y se vuelve a la simulación sin perder nada.
  await page.reload();
  await expect(page.getByText('4 recursos · 3 conexiones')).toBeVisible();
  await page
    .getByRole('group', { name: 'Origen de los datos' })
    .getByRole('button', { name: 'Simulación' })
    .click();
  await expect(page.getByRole('button', { name: 'Ejecutar flujo' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Escenarios' })).toBeVisible();
});

test('avisa de los servicios que no se pudieron descubrir', async ({ page }) => {
  await page.route('/api/topology', (route) =>
    route.fulfill({
      json: { ...TOPOLOGY, issues: [{ service: 'Lambda', message: 'Servicio no disponible' }] },
    }),
  );
  await goLive(page);
  await expect(page.getByRole('alert')).toContainText('no se pudo descubrir Lambda');
  await expect(page.getByRole('alert')).toContainText('Servicio no disponible');
});

test('si LocalStack no responde lo explica, y se puede volver a descubrir', async ({ page }) => {
  let up = false;
  await page.route('/api/topology', (route) =>
    up
      ? route.fulfill({ json: TOPOLOGY })
      : route.fulfill({
          status: 503,
          json: { error: 'No se puede conectar con LocalStack en http://localhost:4566' },
        }),
  );
  await goLive(page);

  await expect(page.getByRole('heading', { name: 'LocalStack no responde' })).toBeVisible();
  await expect(page.getByText('http://localhost:4566')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recursos' })).toContainText(
    'Todavía no hay recursos.',
  );

  up = true;
  await page.getByRole('button', { name: 'Volver a descubrir' }).click();
  await expect(page.getByRole('group', { name: 'Tópico SNS pedidos' })).toBeVisible();
});

test('sin backend (la demo publicada) explica qué hace falta', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ status: 404, body: 'Not Found' }));
  await goLive(page);
  await expect(page.getByRole('heading', { name: 'Sin conexión con el backend' })).toBeVisible();
});
