import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "workbench.spec.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: [["list"], ["html", { open: "never", outputFolder: "artifacts/m10-d/playwright-report" }]],
  outputDir: "artifacts/m10-d/playwright-results",
  use: {
    baseURL: "http://127.0.0.1:4174",
  },
  webServer: {
    command: "npm --prefix apps/editor-workbench run preview -- --host 127.0.0.1 --port 4174",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
