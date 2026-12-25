// La plantilla de la web, en texto: se ejecuta al compilar, no en el navegador.
import type { Content, Step, Stop } from './content/types.js';
import { RELEASE_PAGE, REPO, type Installers } from './release.js';

/** Dónde se publica, con barra final. Al publicar, `site.yml` pasa la que tenga GitHub Pages. */
export const SITE = 'https://pulse.joelmorera.dev/';

export function escapeHtml(text: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  return text.replace(/[&<>"]/g, (c) => map[c] ?? c);
}

const LOGO = `<svg class="logo" width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="14" r="3"/><circle cx="22" cy="7" r="3"/><circle cx="22" cy="21" r="3"/><path d="M9 13l10-5M9 15l10 5"/></svg>`;

function stop({ title, text, detail }: Stop): string {
  const e = escapeHtml;
  return `<section class="stop"><div class="pin"><div class="copy">
        <h2>${e(title)}</h2>
        <p>${e(text)}</p>
        ${detail ? `<p class="detail">${e(detail)}</p>` : ''}
      </div></div></section>`;
}

function step({ title, text, code }: Step): string {
  const e = escapeHtml;
  return `<li>
            <h4>${e(title)}</h4>
            <p>${e(text)}</p>
            ${code ? `<pre><code>${e(code)}</code></pre>` : ''}
          </li>`;
}

export function renderPage(
  c: Content,
  installers: Installers = RELEASE_PAGE,
  site: string = SITE,
): string {
  const e = escapeHtml;
  const base = new URL(site).pathname;
  // En desarrollo y al compilar, Vite antepone la base a las rutas que empiezan por `/`.
  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${e(c.meta.title)}</title>
    <meta name="description" content="${e(c.meta.description)}" />
    <meta name="theme-color" content="#0e1116" />
    <meta property="og:title" content="${e(c.meta.title)}" />
    <meta property="og:description" content="${e(c.meta.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${site}${c.path}" />
    <meta property="og:site_name" content="Pulse" />
    <meta property="og:locale" content="${c.lang === 'es' ? 'es_ES' : 'en_GB'}" />
    <meta property="og:image" content="${site}${c.meta.image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${e(c.meta.imageAlt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="${site}${c.path}" />
    <link rel="alternate" hreflang="${c.lang}" href="${site}${c.path}" />
    <link rel="alternate" hreflang="${c.other.lang}" href="${site}${c.other.path}" />
    <link rel="alternate" hreflang="x-default" href="${site}en/" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="stylesheet" href="/src/style.css" />
    <script type="module" src="/src/main.ts"></script>
  </head>
  <body>
    <a class="skip" href="#content">${e(c.skip)}</a>
    <header class="top">
      <a class="brand" href="${base}${c.path}">${LOGO}Pulse</a>
      <nav>
        <a href="${base}${c.other.path}" lang="${c.other.lang}" hreflang="${c.other.lang}">${e(c.other.label)}</a>
        <a href="${REPO}">${e(c.nav.code)}</a>
        <a class="button small" href="#download">${e(c.nav.download)}</a>
      </nav>
    </header>
    <main id="content">
      <div class="story">
        <div class="track">
          <div class="stage" aria-hidden="true"></div>
          <button class="motion" type="button" hidden data-pause="${e(c.motion.pause)}" data-play="${e(c.motion.play)}"></button>
        </div>
        <section class="hero"><div class="copy">
          <h1>${e(c.hero.title)}</h1>
          <p>${e(c.hero.text)}</p>
          <div class="actions">
            <a class="button" href="#download">${e(c.hero.download)}</a>
            <a class="button quiet" href="${REPO}">${e(c.hero.code)}</a>
          </div>
          <p class="detail">${e(c.hero.note)}</p>
        </div></section>
        ${c.stops.map(stop).join('\n        ')}
      </div>
      <section class="get" id="download">
        <h2>${e(c.get.title)}</h2>
        <p>${e(c.get.text)}</p>
        <div class="actions">
          <a class="button" data-os="windows" href="${e(installers.windows)}">${e(c.get.windows)}</a>
          <a class="button" data-os="linux" href="${e(installers.linux)}">${e(c.get.linux)}</a>
        </div>
        <p class="detail">${e(c.get.note)}</p>
        <div class="start">
          <h3>${e(c.start.title)}</h3>
          <ol role="list">
          ${c.start.steps.map(step).join('\n          ')}
          </ol>
        </div>
      </section>
    </main>
    <footer class="foot">
      <a href="${e(c.footer.authorUrl)}">${e(c.footer.author)}</a>
      <a href="${REPO}/blob/main/LICENSE">${e(c.footer.license)}</a>
    </footer>
  </body>
</html>
`;
}
