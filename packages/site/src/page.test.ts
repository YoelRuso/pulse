import { describe, expect, it } from 'vitest';
import { en } from './content/en.js';
import { es } from './content/es.js';
import { escapeHtml, renderPage, SITE } from './page.js';

describe('renderPage', () => {
  it.each([es, en])('la versión en $lang lleva su idioma y enlaza a la otra', (content) => {
    const html = renderPage(content);
    expect(html).toContain(`<html lang="${content.lang}">`);
    expect(html).toContain(`href="/${content.other.path}" lang="${content.other.lang}"`);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html.match(/class="stop"/g)).toHaveLength(5);
  });

  it('si se publica en una subcarpeta, los enlaces y las direcciones la llevan', () => {
    const html = renderPage(en, undefined, 'https://x.test/pulse/');
    expect(html).toContain('href="/pulse/" lang="es"');
    expect(html).toContain('<link rel="canonical" href="https://x.test/pulse/en/" />');
    expect(html).not.toContain(SITE);
  });

  it('la versión inglesa avisa de que la app está en español', () => {
    expect(en.hero.note).toContain('in Spanish');
  });

  it('cada botón descarga su instalador', () => {
    const html = renderPage(es, { windows: 'https://x.test/a.exe', linux: 'https://x.test/a.deb' });
    expect(html).toContain('data-os="windows" href="https://x.test/a.exe"');
    expect(html).toContain('data-os="linux" href="https://x.test/a.deb"');
  });

  it.each([es, en])('la versión en $lang tiene su imagen para compartir', ({ meta, ...rest }) => {
    // Quien la enlaza no resuelve rutas relativas: hace falta la dirección entera.
    expect(renderPage({ meta, ...rest })).toContain(
      `<meta property="og:image" content="${SITE}${meta.image}" />`,
    );
  });

  it('escapa los textos', () => {
    expect(escapeHtml('<a b="c">&')).toBe('&lt;a b=&quot;c&quot;&gt;&amp;');
  });
});
