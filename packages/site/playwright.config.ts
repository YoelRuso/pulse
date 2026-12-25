import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

// Se prueba la web compilada, con la misma ruta base que en GitHub Pages.
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5174/pulse/', trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm exec vite build && pnpm exec vite preview',
    url: 'http://localhost:5174/pulse/',
    reuseExistingServer: !ci,
  },
});
