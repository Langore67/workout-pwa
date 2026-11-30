import { defineConfig } from '@playwright/test';
import base from './playwright.technique-import.config';

// Dedicated positive intent/exposure workflow server; ordinary production remains gated.
export default defineConfig({
  ...base,
  testMatch: /(?:technique-training-exposure|technique-workout-v2|technique-recording-workflow)\.spec\.ts/,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5183', video: 'off', trace: 'off' },
  webServer: {
    command: 'cross-env VITE_E2E=1 npm run dev -- --host 127.0.0.1 --port 5183 --strictPort',
    url: 'http://127.0.0.1:5183',
    reuseExistingServer: false,
  },
});
