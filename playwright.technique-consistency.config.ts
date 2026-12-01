import { defineConfig } from '@playwright/test';
import base from './playwright.config';
export default defineConfig({ ...base, webServer: undefined,
  outputDir: 'coverage/i7d42-test-results',
  use: { ...base.use, baseURL: process.env.IRONFORGE_I7D42_BASE_URL ?? 'http://127.0.0.1:5192', timezoneId: 'America/New_York', trace: 'off', video: 'off' },
});
