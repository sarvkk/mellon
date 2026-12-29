import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  clearAcpBinaryCache,
  detectInstalledAcpAgents,
  resolveAcpBinary,
  resolveCodexBinary,
} from "@/lib/acp/binaries";
import { grokProbeRevision } from "@/lib/acp/grok-sdk-runtime";

function fakeCodex(dir: string, name: string, version: string, marker: string): string {
  const bin = path.join(dir, name);
  fs.writeFileSync(
    bin,
    `#!/bin/sh
echo x >> ${JSON.stringify(marker)}
echo "codex-cli ${version}"
`,
    { mode: 0o755 },
  );
  return bin;
}

function callCount(marker: string): number {
  try {
    return fs.readFileSync(marker, "utf8").trim().split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}

test("Codex direct resolution caches probes, coalesces concurrent calls, and honors env/refresh", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-codex-cache-"));
  const saved = {
    CODEX_PATH: process.env.CODEX_PATH,
    MELLON_CODEX_TRANSPORT: process.env.MELLON_CODEX_TRANSPORT,
  };
  try {
    const marker = path.join(temp, "calls");
    const a = fakeCodex(temp, "codex-a", "1.2.3", marker);
    const b = fakeCodex(temp, "codex-b", "4.5.6", marker);
    process.env.CODEX_PATH = a;
    delete process.env.MELLON_CODEX_TRANSPORT;

    const first = await resolveCodexBinary();
    assert.equal(first?.version, "1.2.3");
    const second = await resolveCodexBinary();
    assert.equal(second?.version, "1.2.3");
    assert.equal(callCount(marker), 1);

    clearAcpBinaryCache("codex");
    const [left, right] = await Promise.all([resolveCodexBinary(), resolveCodexBinary()]);
    assert.equal(left?.version, "1.2.3");
    assert.equal(right?.version, "1.2.3");
    assert.equal(callCount(marker), 2);

    process.env.CODEX_PATH = b;
    const changed = await resolveCodexBinary();
    assert.equal(changed?.version, "4.5.6");
    assert.equal(callCount(marker), 3);

    const refreshed = await resolveCodexBinary(false);
    assert.equal(refreshed?.version, "4.5.6");
    assert.equal(callCount(marker), 4);

    process.env.MELLON_CODEX_TRANSPORT = "acp";
    assert.equal(await resolveCodexBinary(), undefined);
    assert.equal(callCount(marker), 4);
  } finally {
    if (saved.CODEX_PATH === undefined) delete process.env.CODEX_PATH;
    else process.env.CODEX_PATH = saved.CODEX_PATH;
    if (saved.MELLON_CODEX_TRANSPORT === undefined) delete process.env.MELLON_CODEX_TRANSPORT;
    else process.env.MELLON_CODEX_TRANSPORT = saved.MELLON_CODEX_TRANSPORT;
    clearAcpBinaryCache();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("detectInstalledAcpAgents refresh re-probes Codex while cached status reuses the result", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-detect-cache-"));
  const saved = {
    CODEX_PATH: process.env.CODEX_PATH,
    MELLON_CODEX_TRANSPORT: process.env.MELLON_CODEX_TRANSPORT,
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    OLLAMA_HOST: process.env.OLLAMA_HOST,
    LLAMA_CPP_URL: process.env.LLAMA_CPP_URL,
    GROK_BUILD_API_KEY: process.env.GROK_BUILD_API_KEY,
    CURSOR_API_KEY: process.env.CURSOR_API_KEY,
    CURSOR_API_KEY_FILE: process.env.CURSOR_API_KEY_FILE,
    CURSOR_SERVICE_ACCOUNT_KEY: process.env.CURSOR_SERVICE_ACCOUNT_KEY,
  };
  try {
    const marker = path.join(temp, "calls");
    const bin = fakeCodex(temp, "codex", "7.8.9", marker);
    const emptyBin = path.join(temp, "empty-bin");
    fs.mkdirSync(emptyBin);
    fs.mkdirSync(path.join(temp, "home"));
    process.env.CODEX_PATH = bin;
    delete process.env.MELLON_CODEX_TRANSPORT;
    process.env.PATH = emptyBin;
    process.env.HOME = path.join(temp, "home");
    process.env.OLLAMA_HOST = "http://127.0.0.1:1";
    process.env.LLAMA_CPP_URL = "http://127.0.0.1:1";
    delete process.env.GROK_BUILD_API_KEY;
    delete process.env.CURSOR_API_KEY;
    delete process.env.CURSOR_API_KEY_FILE;
    delete process.env.CURSOR_SERVICE_ACCOUNT_KEY;
    clearAcpBinaryCache();

    const first = await detectInstalledAcpAgents();
    assert.equal(first.find((a) => a.id === "codex")?.version, "7.8.9");
    assert.equal(callCount(marker), 1);
    await detectInstalledAcpAgents();
    assert.equal(callCount(marker), 1);
    await detectInstalledAcpAgents({ refresh: true });
    assert.equal(callCount(marker), 2);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    clearAcpBinaryCache();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("Grok binary status cache invalidates when env key presence changes", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-grok-bin-"));
  const saved = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    GROK_BUILD_API_KEY: process.env.GROK_BUILD_API_KEY,
    CURSOR_API_KEY: process.env.CURSOR_API_KEY,
    CURSOR_API_KEY_FILE: process.env.CURSOR_API_KEY_FILE,
    CURSOR_SERVICE_ACCOUNT_KEY: process.env.CURSOR_SERVICE_ACCOUNT_KEY,
  };
  try {
    process.env.HOME = temp;
    process.env.USERPROFILE = temp;
    delete process.env.CURSOR_API_KEY;
    delete process.env.CURSOR_API_KEY_FILE;
    delete process.env.CURSOR_SERVICE_ACCOUNT_KEY;
    process.env.GROK_BUILD_API_KEY = "fixture-key";
    clearAcpBinaryCache("grok");

    const keyed = await resolveAcpBinary("grok");
    assert.equal(keyed.version, "sdk (api key)");

    delete process.env.GROK_BUILD_API_KEY;
    const signedOut = await resolveAcpBinary("grok");
    assert.equal(signedOut.version, "sdk (sign in)");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    clearAcpBinaryCache();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("Grok probe revision tracks auth metadata without exposing secrets", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-grok-rev-"));
  try {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      HOME: temp,
      GROK_BUILD_API_KEY: "super-secret-value",
    };
    const keyed = grokProbeRevision(env);
    assert.ok(!keyed.includes("super-secret-value"));
    const homeOnly: NodeJS.ProcessEnv = { NODE_ENV: "test", HOME: temp };
    const signedOut = grokProbeRevision(homeOnly);
    assert.notEqual(keyed, signedOut);

    const authDir = path.join(temp, ".cursor", "sdk");
    fs.mkdirSync(authDir, { recursive: true });
    fs.writeFileSync(path.join(authDir, "auth.json"), "fixture");
    const signedIn = grokProbeRevision(homeOnly);
    assert.notEqual(signedOut, signedIn);
    assert.ok(!signedIn.includes("fixture"));

    const mtime = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(authDir, "auth.json"), mtime, mtime);
    assert.notEqual(grokProbeRevision(homeOnly), signedIn);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
