import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:8011",
    viewport: { width: 1440, height: 1100 },
    hasTouch: true,
    launchOptions: existsSync(chrome) ? { executablePath: chrome } : undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command:
      ".venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8011",
    url: "http://127.0.0.1:8011/api/v1/health",
    reuseExistingServer: false,
    env: { AVOW_DB: ".data/e2e.sqlite" },
    timeout: 15000,
  },
});
