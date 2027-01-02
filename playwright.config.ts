import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5173";
const testPort = new URL(baseURL).port || "5173";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,

  // These historical audits read private captures during module collection.
  // Require an explicit opt-in before loading them; preserve their assertions.
  testIgnore: process.env.IRONFORGE_PRIVATE_AUDITS === '1' ? [] : [
    '**/coach-export-compact-exceptions.spec.ts',
    '**/coach-export-daily-projection.spec.ts',
    '**/coach-export-daily-scope.spec.ts',
    '**/coach-export-mobile-handoff.spec.ts',
    '**/coach-export-mobile.spec.ts',
    '**/structured-coach-export-size.spec.ts',
    '**/structured-coach-compact.spec.ts',
  ],

  use: {
    baseURL,
    trace: "on-first-retry",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },

  webServer: {
    command: `cross-env VITE_E2E=1 npm run dev -- --host 127.0.0.1 --port ${testPort} --strictPort`,
    url: baseURL,
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1",
  },

  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "iphone", use: { ...devices["iPhone 14"] } },
    { name: "iphone-webkit-templates", testMatch: ["tests/templates-mobile-layout.spec.ts", "tests/training-evidence-reconciliation.spec.ts", "tests/training-evidence-analytical-invariance.spec.ts", "tests/training-evidence-database-invariance.spec.ts", "tests/session-evidence-diagnostics.spec.ts", "tests/structured-coach-handoff.spec.ts", "tests/coach-export-format.spec.ts", "tests/training-exposure-export.spec.ts", "tests/objective-aware-analytics.spec.ts", "tests/canonical-training-schedule.spec.ts", "tests/i8a4ce-preview.spec.ts", "tests/start-today-shortcuts.spec.ts", "tests/mesocycle-persistence.spec.ts", "tests/weekly-training-calendar.spec.ts", "tests/training-calendar.spec.ts"], use: { ...devices["iPhone 14"], browserName: "webkit" } },
  ],
});
