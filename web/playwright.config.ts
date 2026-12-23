import { defineConfig } from '@playwright/test';

/** Runs against a local chain with the demo loans on it: `npm run node`, `npm run seed:local`, then `npm run e2e`. */
export default defineConfig({
  testDir: 'e2e',
  // The stories share one chain and move its clock, so they run in order.
  workers: 1,
  fullyParallel: false,
  timeout: 240_000,
  expect: { timeout: 60_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'npm run build && npm run build:api && npm run preview',
    env: { PLIMSOLL_PUBLIC_CHAIN: 'local' },
    url: 'http://localhost:5173/api',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
