import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Match the established technique-audit configuration. Servers are started
// explicitly so Windows child-process teardown cannot hold test reports open.
const ordinary = process.env.IRONFORGE_E23_ORDINARY === '1';
const port = ordinary ? 5187 : 5185;
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}`, timezoneId: 'America/New_York' },
  webServer: undefined,
});
