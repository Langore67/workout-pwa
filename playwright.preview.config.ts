import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'https://b72dd5e4.workout-pwa-968.pages.dev';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/planned-workout-templates.preview.spec.ts',
  timeout: 60_000,
  retries: 0,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure', video: 'retain-on-failure' },
  projects: [
    { name: 'chromium-preview', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone-webkit-preview', use: { ...devices['iPhone 14'] } },
  ],
});
