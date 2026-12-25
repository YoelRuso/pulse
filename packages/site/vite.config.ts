import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { en } from './src/content/en.js';
import { es } from './src/content/es.js';
import { renderPage, SITE } from './src/page.js';
import { installersOf, RELEASE_PAGE } from './src/release.js';

/** El workflow de publicación deja aquí la última Release, tal como la da la API de GitHub. */
const releaseFile = process.env.PULSE_RELEASE_JSON;
const installers = releaseFile
  ? installersOf(JSON.parse(readFileSync(releaseFile, 'utf8')))
  : RELEASE_PAGE;

/** Con dominio propio la web está en la raíz; en `github.io`, en `/pulse/`. */
const site = process.env.PULSE_SITE_URL || SITE;

/**
 * Los textos se escriben en el HTML al compilar: la página se lee sin JavaScript y los buscadores
 * la ven entera. Cada idioma es un fichero HTML con la misma plantilla.
 */
function pages(): Plugin {
  return {
    name: 'pulse-pages',
    transformIndexHtml: {
      order: 'pre',
      handler: (_html, { path: file }) =>
        renderPage(file.startsWith('/en/') ? en : es, installers, site),
    },
  };
}

export default defineConfig({
  base: new URL(site).pathname,
  plugins: [pages()],
  server: { port: 5174, strictPort: true },
  preview: { port: 5174, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        es: path.resolve(import.meta.dirname, 'index.html'),
        en: path.resolve(import.meta.dirname, 'en/index.html'),
      },
    },
  },
});
