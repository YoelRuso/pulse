import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const desktopDir = path.resolve(import.meta.dirname, '..');
let app: ElectronApplication;
let base: string;

/** Proyecto de prueba, creado en una carpeta temporal (un .env de ejemplo no se puede subir). */
async function makeProject(): Promise<string> {
  base = await mkdtemp(path.join(tmpdir(), 'pulse-e2e-'));
  const root = path.join(base, 'urbanmove-demo');
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(path.join(root, 'src', 'app.ts'), 'export const saludo: string = "hola";\n');
  await writeFile(path.join(root, '.env'), 'TOKEN=secreto-e2e\n');
  await writeFile(path.join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00]));
  return root;
}

// Un solo arranque para todas las pruebas: la app es de instancia única y un segundo arranque
// mientras la anterior aún se cierra saldría sin abrir ventana.
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // En Linux de CI no hay sandbox de usuario para Chromium.
  const args = process.env.CI && process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'];
  const project = await makeProject();
  app = await electron.launch({
    args,
    cwd: desktopDir,
    env: { ...process.env, PULSE_E2E_PROJECT: project },
  });
});

test.afterAll(async () => {
  await app.close();
  await rm(base, { recursive: true, force: true });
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

test('Acerca de Pulse dice la versión, y sin empaquetar no se actualiza', async () => {
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Acerca de Pulse' }).click();
  const about = page.getByRole('dialog', { name: 'Acerca de Pulse' });
  const { version } = JSON.parse(await readFile(path.join(desktopDir, 'package.json'), 'utf8')) as {
    version: string;
  };
  await expect(about).toContainText(`Versión ${version}`);
  await expect(about.getByRole('status')).toContainText('no se actualiza sola');
  await expect(about.getByRole('button', { name: 'Buscar actualizaciones' })).toHaveCount(0);
  await about.getByRole('button', { name: 'Cerrar' }).click();
  await expect(about).toBeHidden();
});

test('Archivos muestra el proyecto y se recorre con el teclado', async () => {
  const page = await app.firstWindow();
  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  const filesTab = project.getByRole('tab', { name: 'Archivos' });
  // El panel puede estar plegado (empieza así, y la ventana recuerda lo último que se eligió).
  if (!(await filesTab.isVisible())) await page.keyboard.press('Control+Alt+b');
  await filesTab.click();

  await expect(project.getByText('urbanmove-demo')).toBeVisible();
  const tree = project.getByRole('tree', { name: 'Archivos de urbanmove-demo' });
  // Carpetas primero; .git y similares no aparecen.
  await expect(tree.getByRole('treeitem')).toHaveText(['▸▤src', '▢.env', '▢logo.png']);

  await tree.getByRole('treeitem', { name: 'src' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tree.getByRole('treeitem', { name: 'src' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  // Los hijos llegan por IPC después de abrir la carpeta: sin esperar, ↓ iría al hermano (.env).
  await expect(tree.getByRole('treeitem', { name: 'app.ts' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  // El archivo se abre en una pestaña central, con la sintaxis coloreada.
  const tabs = page.getByRole('tablist', { name: 'Lienzo y archivos abiertos' });
  await expect(tabs.getByRole('tab', { name: 'app.ts' })).toHaveAttribute('aria-selected', 'true');
  const code = page.getByLabel('Contenido del archivo');
  await expect(code).toContainText('export const saludo');
  await expect(code.locator('span[style*="color"]').first()).toBeVisible();
});

test('los valores de .env se ocultan y los binarios no se abren', async () => {
  const page = await app.firstWindow();
  const tree = page.getByRole('tree', { name: 'Archivos de urbanmove-demo' });

  await tree.getByRole('treeitem', { name: '.env' }).click();
  const env = page.getByRole('tabpanel', { name: '.env' });
  await expect(env).toContainText('TOKEN=••••');
  await expect(env).toContainText('Los valores de este archivo están ocultos');
  await expect(env).not.toContainText('secreto-e2e');

  await tree.getByRole('treeitem', { name: 'logo.png' }).click();
  await expect(page.getByRole('tabpanel', { name: 'logo.png' })).toContainText(
    'Es un archivo binario',
  );
});

test('los errores del IPC no revelan rutas del disco ni aceptan alias de Windows', async () => {
  const page = await app.firstWindow();
  const attempt = (file: string) =>
    page.evaluate(
      (f) =>
        (
          window as unknown as { pulse: { project: { read: (f: string) => Promise<unknown> } } }
        ).pulse.project
          .read(f)
          .then(
            () => 'leído',
            (e: Error) => e.message,
          ),
      file,
    );

  for (const file of ['no-existe.txt', '.env::$DATA', '../fuera.txt']) {
    const message = await attempt(file);
    expect(message).toContain('No se pudo completar la operación');
    expect(message).not.toContain(base);
    expect(message).not.toContain('secreto-e2e');
  }
});

test('cerrar las pestañas de archivo vuelve al lienzo', async () => {
  const page = await app.firstWindow();
  const tabs = page.getByRole('tablist', { name: 'Lienzo y archivos abiertos' });

  for (const name of ['logo.png', '.env', 'app.ts']) {
    await tabs.getByRole('tab', { name }).focus();
    await page.keyboard.press('Delete');
  }

  await expect(tabs).toBeHidden();
  await expect(page.getByRole('group', { name: 'Cola SQS historial-dlq' })).toBeVisible();
});

test('abrir y cerrar archivos con una ejecución a la vista no rompe el lienzo', async () => {
  const page = await app.firstWindow();
  const tree = page.getByRole('tree', { name: 'Archivos de urbanmove-demo' });
  const tabs = page.getByRole('tablist', { name: 'Lienzo y archivos abiertos' });
  const viewport = page.locator('.react-flow__viewport');
  // Con el lienzo oculto, el reproductor mide cero: antes se encuadraba así y todo quedaba en NaN.
  for (let round = 0; round < 4; round++) {
    await tree.getByRole('treeitem', { name: '.env' }).click();
    await expect(viewport).toBeHidden();
    // Lo que tarda el encuadre animado que ya no debe ocurrir.
    await page.waitForTimeout(400);
    await tabs.getByRole('tab', { name: '.env' }).focus();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('group', { name: 'Cola SQS historial-dlq' })).toBeVisible();
    expect(await viewport.getAttribute('style')).not.toContain('NaN');
  }
});

test('guarda una acción en un escenario, lo cambia, lo lanza y lo borra', async () => {
  const page = await app.firstWindow();
  const queue = 'arn:aws:sqs:us-east-1:000000000000:envios-q';
  const sent: { target: string; body: string }[] = [];
  // Sin LocalStack, como en la CI: el backend se simula y lo que se prueba es el guardado.
  const routes: Record<string, unknown> = {
    '**/api/topology': {
      graph: { nodes: [{ id: queue, kind: 'queue', label: 'envios-q' }], edges: [] },
      issues: [],
      discoveredAt: '2027-01-01T10:00:00.000Z',
    },
    '**/api/spies': { enabled: false, spied: 0 },
    '**/api/queues/messages?**': { queue, total: 0, messages: [] },
  };
  for (const [url, json] of Object.entries(routes))
    await page.route(url, (route) => route.fulfill({ json }));
  await page.route('**/api/events', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/actions/run', (route) => {
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    return route.fulfill({ json: { id: 'm-1' } });
  });
  const sources = page.getByRole('group', { name: 'Origen de los datos' });
  await sources.getByRole('button', { name: 'En vivo' }).click();
  await page.getByRole('group', { name: 'Cola SQS envios-q' }).click();

  // Sin escenarios no hay vista; aparece al guardar el primero.
  const view = page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Escenarios' });
  await expect(view).toHaveCount(0);
  const project = page.getByRole('complementary', { name: 'Panel del proyecto' });
  const save = project.getByRole('form', { name: 'Guardar en un escenario' });
  await project.getByRole('textbox', { name: 'Mensaje' }).fill('{"id": "{{runId}}"}');
  await project.getByRole('button', { name: 'Guardar en un escenario…' }).click();
  await save.getByLabel('Nombre').fill('Envío');
  await save.getByRole('button', { name: 'Crear escenario' }).click();
  await expect(project.getByText('Guardado en «Envío».')).toBeVisible();

  await project.getByRole('textbox', { name: 'Mensaje' }).fill('segundo');
  await project.getByRole('button', { name: 'Guardar en un escenario…' }).click();
  await expect(save.getByLabel('Escenario')).toHaveValue('Envío');
  await save.getByRole('button', { name: 'Añadir paso' }).click();

  const panel = page.getByRole('region', { name: 'Escenarios' });
  if (!(await panel.isVisible())) await view.click();
  await panel.getByRole('button', { name: 'Editar Envío' }).click();
  await panel.getByLabel('Nombre').fill('Envío doble');
  await panel.getByRole('button', { name: 'Renombrar' }).click();
  await panel.getByRole('button', { name: 'Bajar el paso 1' }).click();
  await expect(panel.getByRole('button', { name: 'Subir el paso 2' })).toBeEnabled();
  await panel.getByRole('button', { name: 'Listo' }).click();

  // Está guardado de verdad: al recargar la ventana sigue ahí, y no en la carpeta del proyecto.
  await page.reload();
  const card = panel.getByRole('listitem', { name: 'Envío doble' });
  await card.getByRole('button', { name: 'Lanzar Envío doble' }).click();
  await expect(card.getByRole('status')).toHaveText('Lanzado entero.');
  expect(sent.map((s) => s.target)).toEqual([queue, queue]);
  expect(sent[0]!.body).toBe('segundo');
  expect(sent[1]!.body).toMatch(/^\{"id":"[0-9a-f-]{36}"\}$/);
  await expect(access(path.join(base, 'urbanmove-demo', 'pulse.config.json'))).rejects.toThrow();

  await panel.getByRole('button', { name: 'Editar Envío doble' }).click();
  // Un doble clic solo pregunta: no borra.
  await panel.getByRole('button', { name: 'Borrar' }).dblclick();
  await panel.getByRole('button', { name: '¿Borrar del todo?' }).click();
  await expect(view).toHaveCount(0);

  await page.unrouteAll();
  await sources.getByRole('button', { name: 'Simulación' }).click();
});

test('en Windows la cabecera hace de barra de título, sin la franja del sistema', async () => {
  test.skip(process.platform !== 'win32', 'La barra de título propia solo existe en Windows');
  const page = await app.firstWindow();
  const header = page.getByRole('banner');
  const region = (el: Element) =>
    getComputedStyle(el).getPropertyValue('-webkit-app-region') ||
    getComputedStyle(el).getPropertyValue('app-region');

  // La cabecera arrastra la ventana y mide lo mismo que los botones del sistema.
  expect(await header.evaluate(region)).toBe('drag');
  expect(await header.evaluate((el) => el.getBoundingClientRect().height)).toBe(56);
  // Lo de dentro sigue respondiendo a los clics.
  const sources = page.getByRole('group', { name: 'Origen de los datos' });
  expect(await sources.evaluate(region)).toBe('no-drag');
  // La ventana no tiene barra del sistema: el contenido empieza arriba del todo.
  const [contentY, windowY] = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    return [win.getContentBounds().y, win.getBounds().y];
  });
  expect(contentY - windowY).toBeLessThan(10);
});

test('la pantalla de proyectos se abre desde la barra y se vuelve al proyecto', async () => {
  const page = await app.firstWindow();
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Proyectos' })
    .click();
  await expect(page.getByRole('heading', { name: 'Proyectos recientes' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Abrir carpeta/ })).toBeVisible();
  // Las rutas absolutas no llegan a la ventana.
  expect(await page.content()).not.toContain(base);
  await page.getByRole('button', { name: /Volver a urbanmove-demo/ }).click();
  await expect(page.getByRole('complementary', { name: 'Panel del proyecto' })).toBeVisible();
});

test('el asistente saca el puerto de la documentación y avisa del que falta', async () => {
  const root = path.join(base, 'urbanmove-demo');
  const put = async (file: string, content: string) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), content);
  };
  for (const name of ['viajes', 'pagos']) {
    await put(`${name}/pom.xml`, '<a>spring-boot-starter-actuator</a>');
    await put(`${name}/src/main/java/${name}/App.java`, 'class App {}');
  }
  await put('docs/local.md', '```bash\ncd viajes\nSERVER_PORT=8083 ./mvnw spring-boot:run\n```\n');

  const page = await app.firstWindow();
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Proyectos' })
    .click();
  await page.getByRole('button', { name: /Configurar urbanmove-demo/ }).click();
  const row = (name: string) =>
    page.getByRole('listitem').filter({ has: page.getByLabel(`Incluir ${name}`) });
  await expect(row('Viajes').getByLabel('Puerto')).toHaveValue('8083');
  await expect(row('Viajes')).not.toContainText('Falta el puerto');
  await expect(row('Pagos')).toContainText('Falta el puerto para comprobar la salud');
  await row('Pagos').getByLabel('Puerto').fill('8086');
  await expect(row('Pagos')).not.toContainText('Falta el puerto');
  await page.getByRole('button', { name: 'Ahora no' }).click();

  // La prueba siguiente parte de un proyecto sin servicios.
  for (const dir of ['viajes', 'pagos', 'docs'])
    await rm(path.join(root, dir), { recursive: true });
});

test('el asistente guarda la configuración en Pulse y la exporta al proyecto', async () => {
  const page = await app.firstWindow();
  await page
    .getByRole('navigation', { name: 'Herramientas' })
    .getByRole('button', { name: 'Proyectos' })
    .click();
  await page.getByRole('button', { name: /Configurar urbanmove-demo/ }).click();
  await expect(page.getByRole('heading', { name: 'Configurar urbanmove-demo' })).toBeVisible();
  await expect(page.getByText('No se ha encontrado ningún servicio.')).toBeVisible();

  await page.getByRole('button', { name: 'Guardar en Pulse' }).click();
  await expect(page.getByText('Guardado en Pulse')).toBeVisible();
  // Guardar no escribe en el proyecto.
  const file = path.join(base, 'urbanmove-demo', 'pulse.config.json');
  await expect(access(file)).rejects.toThrow();

  await page.getByRole('button', { name: 'Exportar a pulse.config.json' }).click();
  await expect(page.getByText(/Escrito pulse.config.json/)).toBeVisible();
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({});
  await page.getByRole('button', { name: 'Ir al proyecto' }).click();
  await expect(page.getByRole('group', { name: 'Origen de los datos' })).toBeVisible();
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
