import { defineConfig } from '@playwright/test';

const ci = Boolean(process.env.CI);

// E2E de la app de escritorio: lanza la app compilada (dist + web/dist) con Electron.
// No hace falta servidor web: el backend embebido sirve el front.
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: 1,
  reporter: ci ? 'github' : 'list',
  use: { trace: 'on-first-retry' },
});
