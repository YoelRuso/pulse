import { expect, test, type Page } from '@playwright/test';

/** Lleva la página a la parada `n` (desde 1), con su texto ya asentado. */
async function goTo(page: Page, n: number) {
  await page.evaluate((index) => {
    const stop = document.querySelectorAll<HTMLElement>('.stop')[index]!;
    const top = stop.offsetTop + (stop.offsetHeight - innerHeight) * 0.75;
    scrollTo({ top, behavior: 'instant' });
  }, n - 1);
}
const node = (page: Page, name: string) => page.locator('.node').filter({ hasText: name });

test('al bajar, el mensaje espera, falla y al reenviarlo llega', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Mira por dónde va cada mensaje',
  );

  await goTo(page, 2);
  await expect(node(page, 'billing-q')).toContainText('1 en cola');
  await goTo(page, 3);
  await expect(node(page, 'charge-card')).toHaveClass(/error/);
  await expect(node(page, 'billing-dlq')).toContainText('1 en cola');
  await goTo(page, 4);
  await expect(node(page, 'charge-card')).toHaveClass(/ok/);
  // Al volver a subir se deshace: el guion depende del scroll, no de lo que ya se vio.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(node(page, 'billing-dlq')).toContainText('0 en cola');
  expect(errors).toEqual([]);
});

test('el tráfico de la portada se puede parar', async ({ page }) => {
  await page.goto('./');
  const positions = () =>
    page.locator('.particle').evaluateAll((all) => all.map((c) => c.getAttribute('cx')).join());
  const first = await positions();
  await expect.poll(positions).not.toBe(first);

  await page.getByRole('button', { name: 'Pausar animación' }).click();
  await expect(page.getByRole('button', { name: 'Reanudar animación' })).toBeVisible();
  const paused = await positions();
  await page.waitForTimeout(300);
  expect(await positions()).toBe(paused);
});

test('con menos movimiento no se mueve nada solo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await expect(page.getByRole('button', { name: 'Reanudar animación' })).toBeVisible();
  await goTo(page, 3);
  await expect(node(page, 'billing-dlq')).toHaveClass(/error/);
  await expect(page.getByRole('heading', { name: 'Cuando algo falla' })).toBeInViewport();
});

test('cada idioma lleva al otro, y el lienzo también se traduce', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/pulse\/en\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(node(page, 'billing-q')).toContainText('queued');
  await page.getByRole('link', { name: 'Español' }).click();
  await expect(page).toHaveURL(/\/pulse\/$/);
});

test('la imagen para compartir se sirve, y mide lo que dice', async ({ page }) => {
  for (const path of ['./', './en/']) {
    await page.goto(path);
    const url = await page.locator('meta[property="og:image"]').getAttribute('content');
    const response = await page.request.get(`./${url!.split('/pulse/')[1]}`);
    const png = await response.body();
    // Ancho y alto, en la cabecera del PNG.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('se lee entera y se puede descargar', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(6);
    await expect(page.getByRole('link', { name: 'Descargar para Linux' })).toHaveAttribute(
      'href',
      /releases\/latest$/,
    );
    await expect(page.locator('.start li')).toHaveCount(3);
  });
});

test('la descarga queda centrada, y nada tapa el pie', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  const box = await page.getByRole('heading', { name: 'Pruébalo con tu proyecto' }).boundingBox();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThan(2);
  // `trial` comprueba que un clic llegaría al enlace, sin darlo.
  await page.getByRole('link', { name: 'Licencia MIT' }).click({ trial: true });
});

test('en un móvil no se desborda a lo ancho', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto('./en/');
  await goTo(page, 5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('.start').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
