import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const port = 5173;

// Pruebas de extremo a extremo del front. El modo simulación no necesita backend ni LocalStack,
// así que basta con el servidor de Vite.
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.e2e.ts',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !ci,
  },
});
