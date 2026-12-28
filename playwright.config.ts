import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const port = Number(process.env.MELLON_E2E_PORT) || 3217;
const baseURL = `http://127.0.0.1:${port}`;

// Isolated runtime state per E2E invocation so workspace DB, logs, and secrets
// never touch the developer's real ~/.mellon.
const runHome = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-e2e-home-"));

const serverEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") serverEnv[key] = value;
}
// Playwright reloads the config in each worker. Reuse the runner’s token.
process.env.MELLON_E2E_SESSION_TOKEN ??= randomBytes(24).toString("hex");
const testSessionToken = process.env.MELLON_E2E_SESSION_TOKEN;
Object.assign(serverEnv, {
  NODE_ENV: "production",
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  NEXT_TELEMETRY_DISABLED: "1",
  MELLON_TELEMETRY_ENABLED: "false",
  HOME: runHome,
  OPENCODE_BIN: path.join(root, "scripts", "dev-replay-agent.mjs"),
  CLAUDE_ACP_BIN: path.join(root, "scripts", "dev-replay-agent.mjs"),
  CODEX_ACP_BIN: path.join(root, "scripts", "dev-replay-agent.mjs"),
  MELLON_HOME: runHome,
  MELLON_DB_PATH: path.join(runHome, "mellon.db"),
  MELLON_SESSION_TOKEN: testSessionToken,
  MELLON_SECRETS_DIR: path.join(runHome, "secrets"),
  MELLON_LOG_DIR: path.join(runHome, "logs"),
  MELLON_SECRET_BACKEND: "file",
});

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    launchOptions: process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {},
    baseURL,
    storageState: {
      origins: [],
      cookies: [{
        name: "mellon_session", value: testSessionToken, domain: "127.0.0.1",
        path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax",
      }],
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      // Migration must run against the fresh database before the other
      // suites write their normal workspace reset snapshots.
      name: "first-run",
      testMatch: "**/migration.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      dependencies: ["first-run"],
      testIgnore: "**/migration.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node .next/standalone/server.js",
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
    env: serverEnv,
  },
});
