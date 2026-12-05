import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  workers: 1,
  metadata: { compiledReview: true },
  use: { ...base.use, baseURL: process.env.IRONFORGE_E31_URL ?? 'http://127.0.0.1:5196', timezoneId: 'America/New_York',
    serviceWorkers: 'block', trace: 'off', video: 'off', screenshot: 'off' },
  webServer: undefined,
});
