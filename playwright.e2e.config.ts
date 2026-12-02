import { defineConfig, devices } from '@playwright/test';

/**
 * The agent-loop E2E suite runs against the production build with a real
 * OpenAI-compatible HTTP server (scripts/fake-openai.mjs), so the browser
 * exercises the same fetch/SSE/tool paths as production.
 *
 * `npx playwright test -c playwright.e2e.config.ts`
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'off',
    viewport: { width: 1280, height: 900 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chromium' } }],
  webServer: [
    {
      command: 'node scripts/fake-openai.mjs 3210',
      url: 'http://127.0.0.1:3210/v1/models',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: 'node scripts/fake-mcp.mjs 3211',
      url: 'http://127.0.0.1:3211/__log',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: 'node scripts/serve-dist.mjs 3100',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
