import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { en } from './src/content/en.js';
import { es } from './src/content/es.js';
import { renderPage } from './src/page.js';

/**
 * Los textos se escriben en el HTML al compilar: la página se lee sin JavaScript y los buscadores
 * la ven entera. Cada idioma es un fichero HTML con la misma plantilla.
 */
function pages(): Plugin {
  return {
    name: 'pulse-pages',
    transformIndexHtml: {
      order: 'pre',
      handler: (_html, { path: file }) => renderPage(file.startsWith('/en/') ? en : es),
    },
  };
}

export default defineConfig({
  // GitHub Pages la sirve en https://yoelruso.github.io/pulse/.
  base: '/pulse/',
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
