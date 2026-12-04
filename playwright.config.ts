// Playwright e2e config (Plan 14.8). `npm run test:e2e` builds, starts the server on a free port,
// sets E2E_BASE_URL and runs this config; see scripts/e2e.mjs.
import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Outside the repo by default so lint/format never see it; CI points it into the workspace to upload it.
const out = process.env.E2E_OUTPUT_DIR ?? join(tmpdir(), 'catan-e2e-output');

export default defineConfig({
  testDir: 'apps/client/e2e',
  outputDir: join(out, 'results'),
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: join(out, 'report') }]]
    : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1400, height: 900 },
        // The landing scene is animated; software WebGL (swiftshader) has no spare CPU for it.
        reducedMotion: 'reduce',
        // Software WebGL so the PixiJS board also renders on machines/CI without a GPU.
        launchOptions: {
          args: [
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
          ],
        },
      },
    },
  ],
});
