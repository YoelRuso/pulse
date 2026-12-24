import { describe, expect, it } from 'vitest';
import { en } from './content/en.js';
import { es } from './content/es.js';
import { escapeHtml, renderPage } from './page.js';

describe('renderPage', () => {
  it.each([es, en])('la versión en $lang lleva su idioma y enlaza a la otra', (content) => {
    const html = renderPage(content);
    expect(html).toContain(`<html lang="${content.lang}">`);
    expect(html).toContain(`href="/pulse/${content.other.path}" lang="${content.other.lang}"`);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html.match(/class="stop"/g)).toHaveLength(5);
  });

  it('la versión inglesa avisa de que la app está en español', () => {
    expect(en.hero.note).toContain('in Spanish');
  });

  it('escapa los textos', () => {
    expect(escapeHtml('<a b="c">&')).toBe('&lt;a b=&quot;c&quot;&gt;&amp;');
  });
});
