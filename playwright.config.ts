import { defineConfig } from "@playwright/test";

// The base URL is fixed to 127.0.0.1:4173, so the web server must be
// pinned to the same host/port regardless of PORT/HOST inherited from
// the environment: otherwise serve.mjs could listen elsewhere while
// an unrelated process answers on 4173 and the tests would run
// against a foreign server. reuseExistingServer:false makes an
// already-occupied 4173 a hard failure instead of a silent reuse.
export default defineConfig({
  testDir: "./tests/playwright",
  timeout: 60000,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  failOnFlakyTests: true,
  // Bound into logs/playwright-report.json (config.metadata) so the
  // verifier can prove the report belongs to this exact run/target.
  metadata: {
    verifyRunId: process.env.VERIFY_RUN_ID || "",
    verifyTarget: process.env.VERIFY_TARGET || "reference"
  },
  reporter: [["list"], ["json", { outputFile: "logs/playwright-report.json" }]],
  use: {
    viewport: { width: 800, height: 450 },
    hasTouch: true,
    serviceWorkers: "block",
    reducedMotion: "no-preference",
    baseURL: "http://127.0.0.1:4173",
    launchOptions: {
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    }
  },
  webServer: {
    command: "node tools/serve.mjs",
    url: "http://127.0.0.1:4173/reference/",
    reuseExistingServer: false,
    timeout: 30000,
    env: { PORT: "4173", HOST: "127.0.0.1" }
  }
});
