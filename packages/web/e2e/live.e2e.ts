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

const DEFAULT_CONNECTION = { endpoint: 'http://localhost:4566', region: 'us-east-1' };

async function goLive(page: Page) {
  // Sin esto, Vite intentaría reenviar /api/connection a un backend que no existe.
  await page.route('/api/connection', (route) => route.fulfill({ json: DEFAULT_CONNECTION }));
  // Un 204 cierra el EventSource: sin eventos, salvo en la prueba que los sirve. Pulse lo vuelve a
  // intentar de vez en cuando, pero como nunca llega a abrirse no avisa de ningún corte. Así un
  // backend real que estuviera en marcha no se cuela en las pruebas.
  await page.route('/api/events', (route) => route.fulfill({ status: 204 }));
  await page.route('/api/spies', (route) => route.fulfill({ json: { enabled: false, spied: 0 } }));
  // Sin proyecto abierto, y colas vacías salvo en la prueba que sirve sus mensajes (la ruta que se
  // registra después gana). Sin estas, Vite llena el log de la CI de ECONNREFUSED.
  await page.route('/api/project', (route) =>
    route.fulfill({ json: { name: null, configured: false } }),
  );
  await page.route('**/api/queues/messages?**', (route) =>
    route.fulfill({
      json: {
        queue: new URL(route.request().url()).searchParams.get('id') ?? 'cola',
        total: 0,
        messages: [],
      },
    }),
  );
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

test('el panel Conexión cambia de LocalStack y vuelve a descubrir', async ({ page }) => {
  let connection = DEFAULT_CONNECTION;
  const discoveredAt: string[] = [];
  await goLive(page);
  await page.route('/api/connection', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as typeof connection;
      if (!body.endpoint.includes('localhost')) {
        return route.fulfill({
          status: 400,
          json: { error: 'El endpoint debe apuntar a un LocalStack local' },
        });
      }
      connection = body;
    }
    return route.fulfill({ json: connection });
  });
  await page.route('/api/topology', (route) => {
    discoveredAt.push(connection.endpoint);
    return route.fulfill({ json: TOPOLOGY });
  });
  await page.route('/api/connection/detect', (route) =>
    route.fulfill({
      json: [
        {
          endpoint: 'http://localhost:4567',
          reachable: true,
          version: '2026.10.3',
          services: ['sns', 'sqs'],
        },
      ],
    }),
  );
  await page.reload();

  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Conexión' })
    .click();
  const panel = page.getByRole('region', { name: 'Conexión' });
  await expect(panel.getByLabel('Endpoint')).toHaveValue('http://localhost:4566');

  // Un endpoint que no es local lo rechaza el backend, y se explica.
  await panel.getByLabel('Endpoint').fill('https://sqs.us-east-1.amazonaws.com');
  await panel.getByRole('button', { name: 'Conectar' }).click();
  await expect(panel.getByRole('status')).toContainText('LocalStack local');

  // Buscar ofrece el LocalStack del 4567; elegirlo y conectar vuelve a descubrir contra él.
  await panel.getByRole('button', { name: 'Buscar' }).click();
  await panel.getByRole('button', { name: /localhost:4567/ }).click();
  await expect(panel.getByLabel('Endpoint')).toHaveValue('http://localhost:4567');
  await panel.getByRole('button', { name: 'Conectar' }).click();
  await expect(panel.getByRole('status')).toContainText('Conectado a http://localhost:4567');
  await expect.poll(() => discoveredAt.at(-1)).toBe('http://localhost:4567');
  await expect(page.getByRole('banner').getByRole('status')).toContainText('localhost:4567');

  // Se recuerda: al recargar, el front se la vuelve a pedir al backend.
  connection = DEFAULT_CONNECTION;
  await page.reload();
  await expect.poll(() => connection.endpoint).toBe('http://localhost:4567');
});

test('si el backend se reinicia con otro LocalStack, el front le vuelve a pedir el elegido', async ({
  page,
}) => {
  let connection = DEFAULT_CONNECTION;
  const puts: string[] = [];
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  await page.route('/api/connection', (route) => {
    if (route.request().method() === 'PUT') {
      connection = route.request().postDataJSON() as typeof connection;
      puts.push(connection.endpoint);
    }
    return route.fulfill({ json: connection });
  });
  await page.reload();

  // El usuario elige el LocalStack del 4567.
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Conexión' })
    .click();
  const panel = page.getByRole('region', { name: 'Conexión' });
  await panel.getByLabel('Endpoint').fill('http://localhost:4567');
  await panel.getByRole('button', { name: 'Conectar' }).click();
  await expect(panel.getByRole('status')).toContainText('Conectado a http://localhost:4567');

  // El backend se reinicia: vuelve al de por defecto, y el canal se reabre y lo cuenta.
  connection = DEFAULT_CONNECTION;
  puts.length = 0;
  await page.route('/api/events', (route) =>
    route.fulfill({
      headers: { 'Content-Type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ type: 'health', reachable: true, endpoint: connection.endpoint })}\n\n`,
    }),
  );
  await expect.poll(() => puts, { timeout: 25_000 }).toContain('http://localhost:4567');
  expect(connection.endpoint).toBe('http://localhost:4567');
});

test('si el canal en vivo se corta y no vuelve, la cabecera lo dice, y al volver se recupera', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  // El canal se abre y se corta enseguida; el reintento del navegador encuentra el backend caído
  // (como el 502 del proxy de Vite), y entonces el navegador ya no lo intenta más por su cuenta.
  let backendUp = true;
  await page.route('/api/events', (route) =>
    backendUp
      ? route.fulfill({ headers: { 'Content-Type': 'text/event-stream' }, body: 'retry: 100\n\n' })
      : route.fulfill({ status: 502, body: 'Bad Gateway' }),
  );
  await page.reload();
  const status = page.getByRole('banner').getByRole('status');
  await expect(status).toContainText('descubierta');

  backendUp = false;
  await expect(status).toContainText('Sin conexión con el backend · reintentando', {
    timeout: 10_000,
  });

  // Pulse vuelve a abrir el canal por su cuenta (sin recargar la página).
  backendUp = true;
  await expect(status).toContainText('descubierta', { timeout: 15_000 });
});

test('los contadores de las colas llegan en vivo y la DLQ con mensajes se pone en rojo', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  const stats = {
    type: 'stats',
    at: '2026-12-07T10:00:05.000Z',
    queues: {
      [arn('sqs', 'pedidos-cola')]: { visible: 3, inFlight: 1, delayed: 0 },
      [arn('sqs', 'pedidos-fallidos')]: { visible: 2, inFlight: 0, delayed: 0 },
    },
  };
  await page.route('/api/events', (route) =>
    route.fulfill({
      headers: { 'Content-Type': 'text/event-stream' },
      body: `data: ${JSON.stringify(stats)}\n\n`,
    }),
  );
  await page.reload();

  const queue = page.getByRole('group', { name: 'Cola SQS pedidos-cola' });
  await expect(queue).toContainText('3 en cola · 1 en proceso');
  const dlq = page.getByRole('group', { name: 'Cola SQS pedidos-fallidos' });
  await expect(dlq.getByText('2 en cola')).toHaveClass(/text-err/);

  // El detalle de una cola enseña lo que dice SQS.
  await queue.click();
  const facts = page.getByRole('region', { name: 'Contadores en vivo' });
  await expect(facts).toContainText('Mensajes visibles3');
  await expect(facts).toContainText('En proceso1');
});

test('los servicios propios dicen en el lienzo si responden, fallan o no se comprueban', async ({
  page,
}) => {
  const service = (id: string, label: string, health?: string) => ({
    id: `pulse:node/${id}`,
    kind: 'container',
    label,
    group: id,
    groupSource: 'config',
    ...(health ? { resource: health } : {}),
  });
  const url = (port: number) => `http://localhost:${port}/actuator/health`;
  const nodes = [
    service('reservas', 'Reservas', url(8081)),
    service('pagos', 'Pagos', url(8082)),
    service('viajes', 'Viajes', url(8083)),
    service('precios', 'Precios', url(8084)),
    service('zonas', 'Zonas'),
  ];
  await page.route('/api/topology', (route) =>
    route.fulfill({
      json: {
        ...TOPOLOGY,
        graph: { ...TOPOLOGY.graph, nodes: [...TOPOLOGY.graph.nodes, ...nodes] },
      },
    }),
  );
  await goLive(page);
  const services = {
    type: 'services',
    at: '2026-12-07T10:00:05.000Z',
    services: {
      'pulse:node/reservas': { status: 'up', code: 200 },
      'pulse:node/pagos': { status: 'down', code: 503 },
      'pulse:node/viajes': { status: 'unreachable' },
    },
  };
  await page.route('/api/events', (route) =>
    route.fulfill({
      headers: { 'Content-Type': 'text/event-stream' },
      // Como el backend: los contadores (aquí, ninguna cola) y la salud, cada uno en su evento.
      body: [{ type: 'stats', at: services.at, queues: {} }, services]
        .map((event) => `data: ${JSON.stringify(event)}\n\n`)
        .join(''),
    }),
  );
  await page.reload();

  const card = (label: string) => page.getByRole('group', { name: `Servicio ${label}` });
  await expect(card('Pagos')).toContainText('Servicio · falla (503)');
  await expect(card('Viajes')).toContainText('Servicio · no responde');
  await expect(card('Precios')).toContainText('Servicio · comprobando…');
  await expect(card('Zonas')).toContainText('Servicio · sin comprobar');
  await expect(card('Reservas')).toContainText('Responde (200)');
  await expect(card('Reservas')).not.toContainText('·');

  await card('Zonas').click();
  await expect(page.getByRole('region', { name: 'Salud del servicio' })).toContainText(
    'No tiene URL de salud',
  );

  // Una caja plegada avisa de lo que pasa dentro sin abrirla.
  await page
    .getByRole('group', { name: 'Disposición' })
    .getByRole('button', { name: 'Por servicio' })
    .click();
  await expect(page.getByRole('group', { name: /^Pagos plegado/ })).toContainText(
    'un servicio falla',
  );
  await expect(page.getByRole('group', { name: /^Viajes plegado/ })).toContainText(
    'un servicio no responde',
  );
  await expect(page.getByRole('group', { name: /^Reservas plegado/ })).not.toContainText(
    'responde',
  );
});

/** Sirve las ejecuciones por SSE y recarga para que la vista las reciba al abrir el canal. */
async function serveTraces(page: Page, executions: unknown[]) {
  const body = executions
    .map((execution) => `data: ${JSON.stringify({ type: 'trace', execution })}\n\n`)
    .join('');
  await page.route('/api/events', (route) =>
    route.fulfill({ headers: { 'Content-Type': 'text/event-stream' }, body }),
  );
  await page.reload();
}

const hopsOf = (at: string) => [
  {
    from: arn('sns', 'pedidos'),
    to: arn('sqs', 'pedidos-cola'),
    transport: 'sns',
    status: 'ok',
    at,
    evidence: 'observed',
  },
  {
    from: arn('sqs', 'pedidos-cola'),
    to: arn('lambda', 'function:procesar'),
    transport: 'sqs',
    status: 'error',
    at,
    evidence: 'inferred',
  },
];

async function openExecutions(page: Page) {
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Ejecuciones' })
    .click();
  return page.getByRole('list', { name: 'Ejecuciones' });
}

test('una ejecución reciente se lista y se anima sola en la tabla', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  await serveTraces(page, [
    { id: 'e-nueva', correlationId: 'pedido-42', hops: hopsOf(new Date().toISOString()) },
  ]);

  const list = await openExecutions(page);
  const item = list.getByRole('button', { name: /pedido-42/ });
  await expect(item).toContainText('2 saltos');
  await expect(item).toContainText('incluye saltos deducidos');

  // Cada salto tarda ~1,2 s: la tabla acaba con las dos filas, la segunda deducida.
  const table = page.getByRole('region', { name: /Ejecución/ }).getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3, { timeout: 10_000 });
  await expect(table.getByText('(deducido)')).toHaveCount(1);
  await expect(table.getByRole('row').nth(2)).toContainText('(deducido)');
});

test('una ejecución antigua solo se lista y se reproduce al elegirla', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  const old = new Date(Date.now() - 3_600_000).toISOString();
  await serveTraces(page, [{ id: 'e-vieja', correlationId: 'pedido-7', hops: hopsOf(old) }]);

  const list = await openExecutions(page);
  const item = list.getByRole('button', { name: /pedido-7/ });
  await expect(item).toBeVisible();

  // No se anima sola: la tabla sigue vacía y explica cómo verla.
  const section = page.getByRole('region', { name: /Ejecución/ });
  await expect(section).toContainText('Elige una ejecución en «Ejecuciones»');
  await page.waitForTimeout(1_500);
  await expect(section.getByRole('table')).toHaveCount(0);

  await item.click();
  const table = section.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3, { timeout: 10_000 });
  await expect(table.getByText('(deducido)')).toHaveCount(1);
});

test('el detalle de una cola enseña sus mensajes y el de una Lambda los que le llegaron', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  let asked = '';
  await page.route('**/api/queues/messages?**', (route) => {
    asked = new URL(route.request().url()).searchParams.get('id') ?? '';
    return route.fulfill({
      json: {
        queue: asked,
        total: 1,
        messages: [
          {
            messageId: 'm-1',
            body: '{"pedido":42,"estado":"nuevo"}',
            sentAt: '2026-12-07T10:00:00.000Z',
            receiveCount: 2,
          },
        ],
      },
    });
  });
  const old = new Date(Date.now() - 3_600_000).toISOString();
  await serveTraces(page, [{ id: 'e-vieja', correlationId: 'pedido-7', hops: hopsOf(old) }]);

  // Una cola: lo que tiene ahora, pedido al backend por su ARN.
  await page.getByRole('group', { name: 'Cola SQS pedidos-cola' }).click();
  const inQueue = page.getByRole('region', { name: 'Mensajes en la cola' });
  await expect(inQueue).toContainText('2 recepciones');
  expect(asked).toBe(arn('sqs', 'pedidos-cola'));
  await inQueue.getByText('m-1').click();
  await expect(inQueue.locator('pre')).toContainText('"pedido": 42');

  // Una Lambda no guarda mensajes: los que le llegaron en las ejecuciones vistas.
  await page.getByRole('group', { name: /procesar/ }).click();
  const recent = page.getByRole('region', { name: 'Últimos mensajes' });
  await expect(recent).toContainText('desde pedidos-cola · con error · deducido');
  await expect(recent).toContainText('pedido-7');
});

test('«Mostrar todo» y Esc quitan el recorrido del lienzo y vuelve a verse todo', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  const old = new Date(Date.now() - 3_600_000).toISOString();
  await serveTraces(page, [{ id: 'e-vieja', correlationId: 'pedido-7', hops: hopsOf(old) }]);

  const list = await openExecutions(page);
  // La DLQ no está en el recorrido: se atenúa mientras se ve la ejecución.
  const dlq = page.getByRole('group', { name: /pedidos-fallidos/ }).locator('> div');
  await expect(dlq).not.toHaveClass(/opacity-45/);

  await list.getByRole('button', { name: /pedido-7/ }).click();
  await expect(dlq).toHaveClass(/opacity-45/);
  const chip = page.getByRole('button', { name: /Mostrar todo/ });
  await expect(page.getByText('Recorrido de')).toBeVisible();
  await chip.click();
  await expect(dlq).not.toHaveClass(/opacity-45/);
  await expect(chip).toHaveCount(0);

  // Otra vez, con un clic en una zona vacía del lienzo.
  await list.getByRole('button', { name: /pedido-7/ }).click();
  await expect(dlq).toHaveClass(/opacity-45/);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await expect(dlq).not.toHaveClass(/opacity-45/);

  // Y con Esc, con el foco en el lienzo.
  await list.getByRole('button', { name: /pedido-7/ }).click();
  await expect(dlq).toHaveClass(/opacity-45/);
  await page.getByRole('group', { name: /pedidos-fallidos/ }).focus();
  await page.keyboard.press('Escape');
  await expect(dlq).not.toHaveClass(/opacity-45/);
});

test('las colas espía se encienden desde el panel Ejecuciones', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  const puts: unknown[] = [];
  await page.route('/api/spies', (route) => {
    if (route.request().method() !== 'PUT') {
      return route.fulfill({ json: { enabled: false, spied: 0 } });
    }
    puts.push(route.request().postDataJSON());
    return route.fulfill({ json: { enabled: true, spied: 2 } });
  });
  await page.reload();
  await openExecutions(page);

  const toggle = page.getByRole('button', { name: 'Colas espía' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Espiando 2 tópicos y buses')).toBeVisible();
  expect(puts).toEqual([{ enabled: true }]);
});

test('envía un mensaje a la cola elegida y explica un fallo del backend', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  const sent: unknown[] = [];
  await page.route('/api/actions/run', (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ json: { id: 'm-123' } })
      : route.fulfill({
          status: 404,
          json: {
            error: 'Ese recurso no existe en LocalStack. Vuelve a descubrir la arquitectura.',
          },
        });
  });
  await goLive(page);

  await page.getByRole('group', { name: 'Cola SQS pedidos-cola' }).click();
  const form = page.getByRole('region', { name: 'Enviar un mensaje' });
  await form.getByLabel('Mensaje').fill('{"pedido":1}');
  await expect(form).toContainText('JSON válido.');
  await form.getByRole('button', { name: 'Enviar' }).click();
  await expect(form.getByRole('status')).toContainText('Enviado: m-123');
  expect(sent[0]).toEqual({
    action: 'sqs-send',
    target: arn('sqs', 'pedidos-cola'),
    body: '{"pedido":1}',
  });

  await form.getByRole('button', { name: 'Enviar' }).click();
  await expect(form.getByRole('status')).toContainText('no existe en LocalStack');

  // El tópico publica, y el texto que no es JSON también vale.
  await page.getByRole('group', { name: 'Tópico SNS pedidos' }).click();
  const publish = page.getByRole('region', { name: 'Publicar un mensaje' });
  await publish.getByLabel('Mensaje').fill('hola');
  await expect(publish).toContainText('No es JSON');
});

test('invoca una Lambda y enseña su respuesta y su log, también cuando falla', async ({ page }) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  let calls = 0;
  await page.route('/api/actions/run', (route) => {
    calls += 1;
    return route.fulfill({
      json:
        calls === 1
          ? { id: 'req-1', output: '{"ok":true}', logs: 'START RequestId: req-1' }
          : { id: 'req-2', output: '{"errorMessage":"Pedido marcado para fallar"}', failed: true },
    });
  });
  await goLive(page);

  await page.getByRole('group', { name: 'Lambda procesar' }).click();
  const form = page.getByRole('region', { name: 'Invocar la función' });
  // La entrada de una Lambda tiene que ser JSON: no se llega a enviar.
  await form.getByLabel('Entrada').fill('hola');
  await expect(form).toContainText('Tiene que ser JSON.');
  await form.getByRole('button', { name: 'Invocar' }).click();
  await expect(form.getByRole('status')).toContainText('tiene que ser JSON');
  expect(calls).toBe(0);

  await form.getByLabel('Entrada').fill('{"Records":[]}');
  await form.getByRole('button', { name: 'Invocar' }).click();
  const status = form.getByRole('status');
  await expect(status).toContainText('Invocada: req-1');
  await expect(status).toContainText('{"ok":true}');
  await expect(status).toContainText('START RequestId: req-1');

  await form.getByRole('button', { name: 'Invocar' }).click();
  await expect(status).toContainText('La función ha fallado.');
  await expect(status).toContainText('Pedido marcado para fallar');
});

test('en una arquitectura pequeña el bus se despliega: el minimapa no tapa el botón', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  await page
    .getByRole('group', { name: 'Disposición' })
    .getByRole('button', { name: 'Por eventos' })
    .click();
  await page.getByRole('button', { name: 'Desplegar Bus de eventos' }).click();
  await expect(page.getByRole('group', { name: 'Cola SQS pedidos-cola' })).toBeVisible();
  await page.getByRole('button', { name: 'Plegar Bus de eventos' }).click();
  await expect(page.getByRole('group', { name: 'Cola SQS pedidos-cola' })).toHaveCount(0);
});

test('las flechas del bus llevan los eventos vistos, y se olvidan al mirar otro LocalStack', async ({
  page,
}) => {
  let connection = DEFAULT_CONNECTION;
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  await page.route('/api/connection', (route) => {
    if (route.request().method() === 'PUT') {
      connection = route.request().postDataJSON() as typeof connection;
    }
    return route.fulfill({ json: connection });
  });
  const execution = {
    id: 'corr-1',
    hops: [
      {
        from: arn('sns', 'pedidos'),
        to: arn('sqs', 'pedidos-cola'),
        transport: 'SNS → SQS',
        event: 'PedidoCreado',
        status: 'ok',
        at: '2026-12-07T10:00:00.000Z',
        evidence: 'observed',
      },
    ],
  };
  // Solo el primer LocalStack ha visto pasar algo.
  await page.route('/api/events', (route) =>
    connection.endpoint === DEFAULT_CONNECTION.endpoint
      ? route.fulfill({
          headers: { 'Content-Type': 'text/event-stream' },
          body: `data: ${JSON.stringify({ type: 'trace', execution })}\n\n`,
        })
      : route.fulfill({ status: 204 }),
  );
  await page.reload();
  await page
    .getByRole('group', { name: 'Disposición' })
    .getByRole('button', { name: 'Por eventos' })
    .click();
  // De la cola a la Lambda no se ha visto nada, pero lo que entra en la cola es para ella.
  const label = page.locator('.edge-event-label');
  await expect(label).toHaveText('PedidoCreado');

  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Conexión' })
    .click();
  const panel = page.getByRole('region', { name: 'Conexión' });
  await panel.getByLabel('Endpoint').fill('http://localhost:4567');
  await panel.getByRole('button', { name: 'Conectar' }).click();
  await expect(panel.getByRole('status')).toContainText('Conectado a http://localhost:4567');
  await expect(label).toHaveCount(0);
});

/** Un canal que manda una ejecución recién ocurrida cuando se llama a lo que devuelve. */
async function traceOnDemand(page: Page): Promise<() => void> {
  const execution = () => ({
    id: 'corr-1',
    hops: [
      {
        from: arn('sns', 'pedidos'),
        to: arn('sqs', 'pedidos-cola'),
        transport: 'SNS → SQS',
        event: 'PedidoCreado',
        status: 'ok',
        // Solo se sigue en directo lo que acaba de pasar.
        at: new Date().toISOString(),
        evidence: 'observed',
      },
    ],
  });
  let sent = false;
  let send = () => {};
  const ready = new Promise<void>((resolve) => (send = resolve));
  await page.route('/api/events', async (route) => {
    // En desarrollo React abre el canal dos veces: responden todos los que esperaban.
    if (sent) return route.fulfill({ status: 204 });
    await ready;
    await route.fulfill({
      headers: { 'Content-Type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ type: 'trace', execution: execution() })}\n\n`,
    });
  });
  return () => {
    sent = true;
    send();
  };
}

test('el reproductor que aparece en vivo no tapa recursos, y respeta el zoom del usuario', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  await page
    .getByRole('group', { name: 'Disposición' })
    .getByRole('button', { name: 'Por eventos' })
    .click();
  await page.getByRole('button', { name: 'Desplegar Bus de eventos' }).click();
  // El reproductor sale con el lienzo ya encuadrado.
  const send = await traceOnDemand(page);
  await page.reload();
  const bus = page.locator('.react-flow__node-busframe');
  const bar = page.getByRole('toolbar', { name: 'Reproducción' });
  const viewport = page.locator('.react-flow__viewport');
  await expect(bus).toBeVisible();
  await expect(bar).toHaveCount(0);
  send();
  await expect(bar).toBeVisible();
  // El hueco entre lo más bajo del lienzo y el reproductor.
  const gap = async () => {
    const boxes = await page
      .locator('.react-flow__node')
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().bottom));
    return (await bar.boundingBox())!.y - Math.max(...boxes);
  };
  await expect.poll(gap).toBeGreaterThan(0);

  // Con el lienzo movido a mano, quitar el reproductor no lo recoloca.
  await page.locator('.react-flow__pane').hover({ position: { x: 20, y: 120 } });
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(500);
  const moved = await viewport.getAttribute('style');
  await page.getByRole('button', { name: /Mostrar todo/ }).click();
  await expect(bar).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await viewport.getAttribute('style')).toBe(moved);
});

test('si llega una ejecución al arrastrar un recurso, el lienzo no se mueve hasta soltarlo', async ({
  page,
}) => {
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await goLive(page);
  const send = await traceOnDemand(page);
  await page.reload();
  const node = page.getByRole('group', { name: 'Lambda procesar' });
  const viewport = page.locator('.react-flow__viewport');
  await expect(node).toBeVisible();
  await page.waitForTimeout(500);
  const box = (await node.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 4 });
  const before = (await viewport.getAttribute('style'))!;
  send();
  await expect(page.getByRole('toolbar', { name: 'Reproducción' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await viewport.getAttribute('style')).toBe(before);
  await page.mouse.up();
  await expect(viewport).not.toHaveAttribute('style', before);
});

test('lanza un escenario guardado paso a paso y se para en el primer fallo', async ({ page }) => {
  const sent: { action: string; target: string; body: string; connection: unknown }[] = [];
  let failing = false;
  await page.route('/api/topology', (route) => route.fulfill({ json: TOPOLOGY }));
  await page.route('/api/actions/run', (route) => {
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    return failing
      ? route.fulfill({ status: 503, json: { error: 'LocalStack no responde' } })
      : route.fulfill({ json: { id: 'm-1' } });
  });
  await goLive(page);
  await page.route('/api/project', (route) =>
    route.fulfill({
      json: {
        name: 'Tienda',
        configured: true,
        scenarios: [
          {
            name: 'Pedido doble',
            description: 'Por el tópico y directo a la cola.',
            steps: [
              { action: 'sns-publish', target: 'pedidos', body: { correlationId: '{{runId}}' } },
              { action: 'sqs-send', target: 'pedidos-cola', body: '{{runId}}', waitMs: 100 },
            ],
          },
          {
            name: 'Pedido lento',
            steps: [
              { action: 'sqs-send', target: 'pedidos-cola', body: 'uno' },
              { action: 'sqs-send', target: 'pedidos-cola', body: 'dos', waitMs: 60_000 },
            ],
          },
          {
            name: 'Pedido perdido',
            steps: [{ action: 'sqs-send', target: 'no-existe', body: 'x' }],
          },
        ],
      },
    }),
  );
  await page.reload();

  const panel = page.getByRole('region', { name: 'Escenarios' });
  const card = panel.getByRole('listitem', { name: 'Pedido doble' });
  const launch = card.getByRole('button', { name: 'Lanzar Pedido doble' });
  // Un doble clic lo lanza una vez, y no lo detiene.
  await launch.dblclick();
  await expect(card.getByRole('status')).toHaveText('Lanzado entero.');
  expect(sent.map((s) => s.target)).toEqual([arn('sns', 'pedidos'), arn('sqs', 'pedidos-cola')]);
  // Los dos pasos comparten el identificador de la ejecución.
  const first = JSON.parse(sent[0]!.body) as { correlationId: string };
  expect(first.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  expect(sent[1]!.body).toBe(first.correlationId);
  // Cada paso dice a qué LocalStack va.
  expect(sent[1]!.connection).toEqual(DEFAULT_CONNECTION);

  // Un destino que no existe se dice antes de lanzar nada.
  const lost = panel.getByRole('listitem', { name: 'Pedido perdido' });
  await expect(lost).toContainText('No hay ninguna cola «no-existe»');
  await expect(lost.getByRole('button', { name: 'Lanzar Pedido perdido' })).toBeDisabled();

  failing = true;
  await launch.click();
  await expect(card.getByRole('status')).toHaveText('Ha fallado el paso 1 de 2.');
  await expect(card).toContainText('LocalStack no responde');
  await expect(card).toContainText('Sin lanzar');
  expect(sent).toHaveLength(3);

  failing = false;
  const long = panel.getByRole('listitem', { name: 'Pedido lento' });
  await long.getByRole('button', { name: 'Lanzar Pedido lento' }).click();
  await long.getByRole('button', { name: 'Detener Pedido lento' }).click();
  await expect(long.getByRole('status')).toHaveText('Detenido: 1 de 2 pasos lanzados.');
  expect(sent).toHaveLength(4);
});
