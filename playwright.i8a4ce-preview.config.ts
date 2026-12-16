import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "https://feature-i8a4b-structured-pre.workout-pwa-968.pages.dev";

export default defineConfig({
  testDir: "./tests",
  testMatch: "i8a4ce-preview.spec.ts",
  timeout: 90_000,
  retries: 0,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure", video: "retain-on-failure" },
  projects: [
    { name: "chromium-preview", use: { ...devices["Desktop Chrome"] } },
    { name: "iphone-webkit-preview", use: { ...devices["iPhone 14"] } },
  ],
});
