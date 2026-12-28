// Run after pnpm build. The server's fetch is replaced before its first import.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const home = fs.mkdtempSync(join(tmpdir(), "mellon-boot-"));
const spy = join(home, "spy.cjs");
const events = join(home, "events");
fs.writeFileSync(
  spy,
  `
  global.fetch = async (url, init) => {
    require("node:fs").appendFileSync(${JSON.stringify(events)}, JSON.stringify({url:String(url),body:init?.body})+"\\n");
    throw new Error("Network disabled");
  };
`,
);

function read() {
  if (!fs.existsSync(events)) return [];
  return fs
    .readFileSync(events, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((r) => r.url.includes("ingest.mellonlab.space"));
}

async function launch(value, expected) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  await once(socket, "close");
  const token = crypto.randomUUID();
  const env = {
    ...process.env,
    PORT: String(port),
    HOME: home,
    USERPROFILE: home,
    MELLON_HOME: home,
    MELLON_DB_PATH: join(home, "test.db"),
    MELLON_LOG_DIR: home,
    MELLON_SECRETS_DIR: home,
    HOSTNAME: "127.0.0.1",
    MELLON_SESSION_TOKEN: token,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  // Simulate ordinary runtime settings only inside the isolated, stubbed child.
  for (const key of [
    "DO_NOT_TRACK",
    "CI",
    "MELLON_TELEMETRY_ENABLED",
    "NODE_TEST_CONTEXT",
    "MELLON_E2E_SESSION_TOKEN",
    "npm_lifecycle_event",
  ])
    delete env[key];
  const child = spawn(
    process.execPath,
    ["--require", spy, ".next/standalone/server.js"],
    { env, stdio: ["ignore", "ignore", "inherit"] },
  );
  const exit = once(child, "exit");
  try {
    const api = (enabled) =>
      fetch("http://127.0.0.1:" + port + "/api/telemetry", {
        headers: {
          "x-mellon-token": token,
          "content-type": "application/json",
        },
        method: enabled == null ? "GET" : "POST",
        body: enabled == null ? undefined : JSON.stringify({ enabled }),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    let res;
    for (let i = 0; i < 60 && !res; i++) {
      if (child.exitCode !== null) throw new Error("Standalone server exited");
      res = await api().catch(() => null);
      if (!res) await delay(250);
    }
    assert.equal(res?.status, 200);
    assert.equal((await res.json()).disabled, false);
    assert.equal(read().length, expected);
    if (value !== undefined)
      assert.equal((await (await api(value)).json()).enabled, value);
    await delay(250);
    assert.equal(read().length, expected);
  } finally {
    child.kill("SIGTERM");
    await exit;
  }
}

try {
  await launch(true, 0);
  await launch(false, 1);
  await launch(undefined, 1);
  const data = JSON.parse(read()[0].body);
  assert.deepEqual(Object.keys(data).sort(), ["event", "id"]);
  assert.equal(data.event, "app_started");
  console.log("Passed startup consent, opt-out and no backfill");
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
