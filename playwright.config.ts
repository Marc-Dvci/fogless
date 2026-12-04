import { defineConfig, devices } from '@playwright/test'

// BASE_URL points the suite at a running server (the Docker container in CI); without it, Playwright
// starts the production preview itself.
const external = process.env.BASE_URL

export default defineConfig({
  testDir: './tests/browser',
  timeout: 25_000,
  fullyParallel: false,
  forbidOnly: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1366, height: 768 },
    baseURL: external ?? 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  webServer: external
    ? undefined
    : {
        command: 'npm run preview -- --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
      },
})
