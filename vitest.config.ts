import { defineConfig } from 'vitest/config';

// Permite lanzar todas las pruebas desde la raíz con `pnpm vitest`.
export default defineConfig({
  test: {
    projects: ['packages/*'],
  },
});
