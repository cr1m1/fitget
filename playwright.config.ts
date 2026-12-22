import { defineConfig, devices } from "@playwright/test";

// The designer, end to end: the real setup.mjs server with a stand-in iCloud folder and client folder.
export const E2E_HOME = "test-results/e2e";
const PORT = 5299;

export default defineConfig({
  testDir: "test/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off", viewport: { width: 1440, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `rm -rf ${E2E_HOME} && mkdir -p ${E2E_HOME}/icloud ${E2E_HOME}/home && node setup.mjs --no-open`,
    url: `http://127.0.0.1:${PORT}/status`,
    reuseExistingServer: false,
    env: { FITGET_PORT: String(PORT), FITGET_ICLOUD: `${E2E_HOME}/icloud`, FITGET_HOME: `${E2E_HOME}/home` },
  },
});
