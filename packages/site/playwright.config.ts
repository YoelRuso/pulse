import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

// Se prueba la web compilada, en la raíz, como en su dominio.
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5174/', trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm exec vite build && pnpm exec vite preview',
    url: 'http://localhost:5174/',
    reuseExistingServer: !ci,
  },
});
