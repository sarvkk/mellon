#!/usr/bin/env node
/**
 * Packaged macOS `.app` verification smoke test:
 *   1. Locates the built `Mellon.app` under `release/`.
 *   2. Verifies its code signature (`codesign --verify --deep --strict`).
 *   3. Copies `Mellon.app` into a temporary directory and marks it read-only
 *      (`chmod -R a-w`) to simulate `/Applications` and App Translocation.
 *   4. Launches the real binary with `MELLON_SMOKE_TEST=1` and isolated profile
 *      paths, asserting `[mellon-smoke] window-ready` and a clean exit code 0.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

const root = process.cwd();
const timeoutMs = Number(process.env.MELLON_SMOKE_TIMEOUT_MS) || 90_000;

function parseAppArg(argv) {
  const idx = argv.indexOf("--app");
  if (idx !== -1 && argv[idx + 1]) return path.resolve(argv[idx + 1]);
  return null;
}

function findPackagedMacApp() {
  const explicit = parseAppArg(process.argv.slice(2));
  if (explicit) {
    if (!fs.existsSync(explicit)) {
      throw new Error(`Specified .app bundle not found: ${explicit}`);
    }
    return explicit;
  }

  const candidates = [
    path.join(root, "release", "mac-arm64", "Mellon.app"),
    path.join(root, "release", "mac", "Mellon.app"),
    path.join(root, "release", "mac-universal", "Mellon.app"),
    path.join(root, "release", "mac-x64", "Mellon.app"),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      `No packaged Mellon.app found under release/. Run "pnpm package:mac" first. Checked: ${candidates.join(", ")}`,
    );
  }
  return found;
}

function verifySignature(appPath) {
  console.log(`[smoke:mac] Verifying code signature on ${appPath}`);
  execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", appPath], {
    stdio: "inherit",
  });
}

function launchReadOnlyBundle(appPath) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-mac-smoke-"));
  const readonlyApp = path.join(tempRoot, "Mellon.app");
  const userDataDir = path.join(tempRoot, "user-data");
  const mellonHome = path.join(tempRoot, "mellon-home");

  const cleanup = () => {
    try {
      execFileSync("chmod", ["-R", "u+w", tempRoot], { stdio: "ignore" });
    } catch {
      // ignore
    }
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(mellonHome, { recursive: true });

    console.log(`[smoke:mac] Copying bundle to read-only sandbox: ${readonlyApp}`);
    execFileSync("ditto", [appPath, readonlyApp], { stdio: "inherit" });
    execFileSync("chmod", ["-R", "a-w", readonlyApp], { stdio: "inherit" });

    const binary = path.join(readonlyApp, "Contents", "MacOS", "Mellon");
    if (!fs.existsSync(binary)) {
      throw new Error(`Executable not found inside bundle: ${binary}`);
    }

    return new Promise((resolve, reject) => {
      const child = spawn(binary, [`--user-data-dir=${userDataDir}`], {
        cwd: tempRoot,
        env: {
          ...process.env,
          // When the smoke test is spawned from Electron (T3 Code, VS Code,
          // etc.), ELECTRON_RUN_AS_NODE makes the app binary behave like Node
          // and reject Electron flags such as --user-data-dir.
          ELECTRON_RUN_AS_NODE: undefined,
          MELLON_HOME: mellonHome,
          MELLON_SMOKE_TEST: "1",
          MELLON_SMOKE_HOLD_MS: process.env.MELLON_SMOKE_HOLD_MS || "800",
          ELECTRON_ENABLE_LOGGING: "0",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });

      let output = "";
      let ready = false;
      const onData = (chunk) => {
        const text = chunk.toString("utf8");
        output += text;
        if (text.includes("[mellon-smoke] window-ready")) ready = true;
        if (output.length > 40_000) output = output.slice(-40_000);
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);

      const timer = setTimeout(() => {
        output += "\n[smoke:mac] timed out — killing Mellon.app\n";
        child.kill("SIGKILL");
      }, timeoutMs);

      child.on("error", (err) => {
        clearTimeout(timer);
        cleanup();
        reject(err);
      });

      child.on("exit", (code, signal) => {
        clearTimeout(timer);
        cleanup();
        if (ready && code === 0) {
          resolve();
          return;
        }
        const tail = output.trim().split("\n").slice(-35).join("\n");
        reject(
          new Error(
            `Packaged macOS smoke failed (code=${code}, signal=${signal}, ready=${ready}).\n${tail}`,
          ),
        );
      });
    });
  } catch (err) {
    cleanup();
    throw err;
  }
}

async function main() {
  if (process.platform !== "darwin") {
    console.error("[smoke:mac] This smoke test must run on macOS.");
    process.exit(1);
  }
  const appPath = findPackagedMacApp();
  verifySignature(appPath);
  await launchReadOnlyBundle(appPath);
  console.log("[smoke:mac] Packaged Mellon.app passed signature verification and read-only launch smoke.");
}

main().catch((err) => {
  console.error("[smoke:mac]", err instanceof Error ? err.message : err);
  process.exit(1);
});
