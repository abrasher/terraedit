import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: 'html',
  use: {
    trace: 'on-first-retry',
    headless: true,
    launchOptions: {
      env: {
        ...process.env,
        TEST_MODE: 'true',
      },
    },
  },
  projects: [
    {
      name: 'electron',
      use: {
        channel: 'electron',
        args: ['out/main/index.js', '--test-mode'],
      },
    },
  ],
})
