// La imagen que sale al compartir el enlace, en los dos idiomas: la portada de la web, sin menú ni
// botones y con el título más grande. Se regenera a mano (`pnpm --filter @pulse/site og`) si cambia la
// portada, y se sube al repositorio: publicar la web no necesita un navegador.
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const PAGES = [
  { path: '', file: 'og-es.png' },
  { path: 'en/', file: 'og-en.png' },
];
/** Cuánto tráfico pasa antes de la foto: en este punto se ven tres mensajes en marcha. */
const TRAFFIC_MS = 1000;
const STYLE = `
  .top { padding: 48px 64px 0; background: none; }
  .top nav, .motion, .hero .copy > :not(h1) { display: none; }
  .brand { font-size: 32px; gap: 12px; }
  .logo { width: 44px; height: 44px; }
  .hero { align-items: end; padding: 0 64px 64px; margin: 0; }
  .hero .copy { max-width: 600px; }
  .hero h1 { font-size: 88px; }
  .particle { r: 9px; }
  .particle.tail { r: 6px; }
`;

const server = await createServer({ root, server: { port: 5175, strictPort: true } });
await server.listen();
const browser = await chromium.launch();
try {
  for (const { path: url, file } of PAGES) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    // Con el reloj parado desde antes de cargar, los mensajes salen siempre en el mismo punto.
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
    await page.goto(`http://localhost:5175/pulse/${url}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: STYLE });
    await page.evaluate('document.fonts.ready.then(() => true)');
    await page.clock.runFor(TRAFFIC_MS);
    await page.screenshot({ path: path.join(root, 'public', file) });
    console.log(`public/${file}`);
  }
} finally {
  await browser.close();
  await server.close();
}
