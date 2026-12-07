import config from './playwright.config';

// Build first with VITE_STRUCTURED_TRAINING_ENABLED=0 and
// --outDir coverage/i8a3f-disabled-dist. This flag is test-only, not a capability.
process.env.IRONFORGE_ACTIVITY_DISABLED_BUILD = '1';
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5223';
const port = new URL(baseURL).port || '5223';
export default {
  ...config,
  testMatch: 'import-activity-disabled.spec.ts',
  use: { ...config.use, baseURL },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort --outDir coverage/i8a3f-disabled-dist`,
    url: baseURL,
    reuseExistingServer: false,
  },
};
