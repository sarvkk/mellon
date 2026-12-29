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
import { execFileSync } from "node:child_process";
import { runElectronSmoke } from "./run-electron-smoke.mjs";

const root = process.cwd();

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

function verifyNativeModules(appPath) {
  const binary = path.join(appPath, "Contents", "MacOS", "Mellon");
  const standaloneDir = path.join(appPath, "Contents", "Resources", "app", ".next", "standalone");
  if (!fs.existsSync(standaloneDir)) {
    throw new Error(`Standalone directory not found inside bundle: ${standaloneDir}`);
  }
  const probe = [
    'const { createRequire } = require("node:module");',
    'const path = require("node:path");',
    'const req = createRequire(path.join(process.cwd(), "package.json"));',
    'const tryResolve = (r, id) => {',
    "  try { return r.resolve(id); } catch (err) {",
    '    if (err && err.code === "MODULE_NOT_FOUND") return null;',
    "    throw err;",
    "  }",
    "};",
    "(async () => {",
    '  const sdk = await import("@cursor/sdk");',
    '  if (typeof sdk.Cursor !== "function") throw new Error("@cursor/sdk did not export Cursor");',
    '  const loaded = ["@cursor/sdk"];',
    '  const nextPkg = tryResolve(req, "next/package.json");',
    '  const sharpPath = tryResolve(req, "sharp") || (nextPkg && tryResolve(createRequire(nextPkg), "sharp"));',
    "  if (sharpPath) {",
    "    const sharp = req(sharpPath);",
    '    if (typeof sharp !== "function") throw new Error("sharp did not export a function");',
    '    loaded.push("sharp");',
    "  }",
    '  console.log(`[smoke:mac] Verified native standalone modules (${loaded.join(", ")})`);',
    "})().catch((err) => { console.error(err); process.exit(1); });",
  ].join("\n");
  execFileSync(binary, ["-e", probe], {
    cwd: standaloneDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: "inherit",
  });
}

async function launchReadOnlyBundle(appPath) {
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

    verifyNativeModules(readonlyApp);

    await runElectronSmoke(binary, [`--user-data-dir=${userDataDir}`], {
      cwd: tempRoot,
      label: "Packaged macOS",
      // A parent Electron process can otherwise force the packaged binary into Node mode.
      env: { ELECTRON_RUN_AS_NODE: undefined, MELLON_HOME: mellonHome },
    });
  } finally {
    cleanup();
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
  console.log(
    "[smoke:mac] Packaged Mellon.app passed signature verification, native module probe, and read-only launch smoke.",
  );
}

main().catch((err) => {
  console.error("[smoke:mac]", err instanceof Error ? err.message : err);
  process.exit(1);
});
