import { defineConfig } from '@playwright/test';
import base from './playwright.technique-strength.config';
export default defineConfig({ ...base,
  testMatch: /(?:structured-comparable-strength|technique-training-production)\.spec\.ts/,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5188' },
  webServer: { command: 'cross-env VITE_E2E=1 npm run dev -- --host 127.0.0.1 --port 5188 --strictPort', url: 'http://127.0.0.1:5188', reuseExistingServer: false },
});
