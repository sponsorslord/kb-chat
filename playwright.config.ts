import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  use: { viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  webServer: [
    {
      command: "pnpm --filter @kb/backend dev",
      url: "http://localhost:4000/api/health",
      reuseExistingServer: true,
      timeout: 60000,
    },
    {
      command: "pnpm --filter @kb/frontend dev",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 60000,
    },
  ],
});
