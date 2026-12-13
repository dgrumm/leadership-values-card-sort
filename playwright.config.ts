import { defineConfig, devices } from '@playwright/test';

/**
 * One address for everything: the Worker serves the built app, the API and the socket
 * (F9). Tests build the app and start that one server, the same way the README does.
 *
 * Three browsers (F11): desktop Chrome, desktop Safari (WebKit) and iPhone Safari.
 * No retries: a test that only passes on the second try is a failing test.
 */
const PORT = 8788;
const TEST_SECRET = 'e2e-only-secret-not-for-real-sessions';
// PREVIEW_URL points the tests at a deployed preview instead of a local server (F15).
const PREVIEW_URL = process.env['PREVIEW_URL'];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  workers: process.env['CI'] ? 2 : 4,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: PREVIEW_URL ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: PREVIEW_URL ? undefined : {
    command: `pnpm build && pnpm --filter @values-cards/party exec wrangler dev --port ${PORT} --var SESSION_TOKEN_SECRET:${TEST_SECRET}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'] } },
    // The sample looks are judged on the two desktop engines at fixed sizes (F1); the phone
    // project runs the journeys.
    { name: 'iphone-webkit', use: { ...devices['iPhone 15'] }, testIgnore: /visual\// },
  ],
});
