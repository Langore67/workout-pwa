import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Dedicated server: never reuse an ordinary development server for the inactive
// V2 integration. VITE_E2E is test-build capability, not a persisted user flag.
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5182' },
  webServer: {
    command: 'cross-env VITE_E2E=1 npm run dev -- --host 127.0.0.1 --port 5182 --strictPort',
    url: 'http://127.0.0.1:5182',
    reuseExistingServer: false,
  },
});
