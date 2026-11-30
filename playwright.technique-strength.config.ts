import { defineConfig } from '@playwright/test';
import base from './playwright.technique-exposure.config';
export default defineConfig({ ...base,
  testMatch: /(?:strength-signal-intent|technique-training-exposure|technique-workout-v2|technique-recording-workflow)\.spec\.ts/,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5185' },
  webServer: { command: 'cross-env VITE_E2E=1 npm run dev -- --host 127.0.0.1 --port 5185 --strictPort', url: 'http://127.0.0.1:5185', reuseExistingServer: false },
});
