import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  SESSION_COOKIE_NAME,
  SESSION_HEADER_NAME,
  extractSessionToken,
  getConfiguredSessionToken,
  hasValidSessionToken,
  isLoopbackHostname,
  readCookieValue,
  timingSafeTokenEqual,
} from "@/lib/auth";
import {
  appendLog,
  getLogFilePath,
  listLogFiles,
  readRecentLogs,
} from "@/lib/logger";
import { buildDiagnosticsSnapshot, formatDiagnosticsText } from "@/lib/diagnostics";
import {
  getProviderApiKey,
  getSecretBackend,
  hydrateProviderConfig,
  providerKeyConfigured,
  setProviderApiKey,
} from "@/lib/secrets";

function withEnv<T>(updates: Record<string, string | undefined>, fn: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(updates)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function headerFrom(values: Record<string, string | undefined>) {
  return (name: string) => values[name.toLowerCase()];
}

test("auth: token comparison, cookie/header extraction, and loopback detection", () => {
  assert.equal(timingSafeTokenEqual("abc123", "abc123"), true);
  assert.equal(timingSafeTokenEqual("abc123", "abc124"), false);
  assert.equal(timingSafeTokenEqual("abc", "abcd"), false);
  assert.equal(timingSafeTokenEqual("", ""), false);

  assert.equal(readCookieValue("a=1; mellon_session=tok%2Fen; b=2", SESSION_COOKIE_NAME), "tok/en");
  assert.equal(readCookieValue(null, SESSION_COOKIE_NAME), "");

  assert.equal(
    extractSessionToken(headerFrom({ [SESSION_HEADER_NAME]: "header-token" })),
    "header-token",
  );
  assert.equal(
    extractSessionToken(headerFrom({ authorization: "Bearer bearer-token" })),
    "bearer-token",
  );
  assert.equal(
    extractSessionToken(headerFrom({ cookie: `x=1; ${SESSION_COOKIE_NAME}=cookie-token` })),
    "cookie-token",
  );

  assert.deepEqual(
    ["localhost", "127.0.0.1", "::1", "[::1]", "LOCALHOST"].map(isLoopbackHostname),
    [true, true, true, true, true],
  );
  assert.equal(isLoopbackHostname("192.168.1.20"), false);
  assert.equal(isLoopbackHostname("evil.test"), false);

  withEnv({ MELLON_SESSION_TOKEN: "secret-token" }, () => {
    assert.equal(getConfiguredSessionToken(), "secret-token");
    assert.equal(
      hasValidSessionToken(headerFrom({ [SESSION_HEADER_NAME]: "secret-token" })),
      true,
    );
    assert.equal(
      hasValidSessionToken(headerFrom({ authorization: "Bearer secret-token" })),
      true,
    );
    assert.equal(
      hasValidSessionToken(headerFrom({ cookie: `${SESSION_COOKIE_NAME}=secret-token` })),
      true,
    );
    assert.equal(hasValidSessionToken(headerFrom({})), false);
    assert.equal(hasValidSessionToken(headerFrom({ [SESSION_HEADER_NAME]: "wrong-token" })), false);
  });
  withEnv({ MELLON_SESSION_TOKEN: undefined }, () => {
    assert.equal(getConfiguredSessionToken(), "");
    assert.equal(hasValidSessionToken(headerFrom({})), true);
  });
});

test("logger: rolling file append, listing, recent tail, and size rotation", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-logs-"));
  try {
    withEnv({ MELLON_LOG_DIR: dir, MELLON_LOG_MAX_BYTES: "4096", MELLON_LOG_KEEP_FILES: "2" }, () => {
      appendLog("info", "test", "first line", { n: 1 });
      appendLog("warn", "test", "second line");
      const recent = readRecentLogs(10);
      assert.ok(recent.some((line) => line.includes("first line") && line.includes('{"n":1}')));
      assert.ok(recent.some((line) => line.includes("second line")));

      assert.equal(listLogFiles().length, 1);
      assert.equal(listLogFiles()[0]?.name, "mellon.log");
      assert.ok(fs.existsSync(getLogFilePath()));

      // Force rotation by writing far beyond max bytes.
      for (let i = 0; i < 300; i += 1) {
        appendLog("debug", "rotate", `payload-${i}-${"x".repeat(60)}`);
      }
      const names = listLogFiles().map((f) => f.name);
      assert.ok(names.includes("mellon.log"));
      assert.ok(names.includes("mellon.log.1"));
      assert.ok(names.length <= 3);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("diagnostics: snapshot shape and human-readable text", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-diag-"));
  try {
    withEnv(
      {
        MELLON_LOG_DIR: dir,
        MELLON_SESSION_TOKEN: "tok",
        MELLON_SECRET_BACKEND: "file",
      },
      () => {
        appendLog("info", "diag", "hello diagnostics");
        const snapshot = buildDiagnosticsSnapshot({
          version: "9.9.9",
          agents: [
            {
              id: "opencode",
              command: "opencode",
              installed: true,
              version: "1.0.0",
              path: "/usr/bin/opencode",
            },
          ],
        });
        assert.equal(snapshot.app.version, "9.9.9");
        assert.equal(snapshot.runtime.sessionTokenConfigured, true);
        assert.equal(snapshot.runtime.logDir, dir);
        assert.equal(snapshot.agents.length, 1);
        assert.ok(snapshot.recentLogs.some((line) => line.includes("hello diagnostics")));

        const text = formatDiagnosticsText(snapshot);
        assert.match(text, /Mellon diagnostics/);
        assert.match(text, /App: Mellon v9\.9\.9/);
        assert.match(text, /sessionToken=configured/);
        assert.match(text, /- opencode: installed \(1\.0\.0\)/);
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("secrets: encrypted file store, provider keys, and config hydration", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-secrets-"));
  try {
    withEnv(
      { MELLON_SECRETS_DIR: dir, MELLON_SECRET_BACKEND: "file" },
      () => {
        assert.equal(getSecretBackend(), "encrypted-file");
        assert.equal(providerKeyConfigured("api"), false);

        assert.equal(setProviderApiKey("api", "  sk-test-secret  "), true);
        assert.equal(getProviderApiKey("api"), "sk-test-secret");
        assert.equal(providerKeyConfigured("api"), true);

        // Stored encrypted at rest, never plaintext on disk.
        const enc = fs.readFileSync(path.join(dir, "secrets.enc"), "utf8");
        assert.ok(!enc.includes("sk-test-secret"));

        const hydrated = hydrateProviderConfig("api", {
          preset: "openrouter",
          label: "OpenRouter",
          standard: "openai-compatible",
          baseUrl: "https://openrouter.ai/api/v1",
          customModel: "",
        });
        assert.equal(hydrated.apiKey, "sk-test-secret");

        const explicit = hydrateProviderConfig("api", {
          preset: "openrouter",
          label: "OpenRouter",
          standard: "openai-compatible",
          baseUrl: "https://openrouter.ai/api/v1",
          customModel: "",
          apiKey: "explicit-key",
        });
        assert.equal(explicit.apiKey, "explicit-key");

        assert.equal(setProviderApiKey("api", "   "), false);
        assert.equal(getProviderApiKey("api"), "");
        assert.equal(providerKeyConfigured("api"), false);
      },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
