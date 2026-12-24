#!/usr/bin/env node
/**
 * Packages Mellon for macOS in either:
 *   - Signed mode (when CSC_LINK / MAC_CERTS_P12 is configured): enforces code
 *     signing with Developer ID and optional Apple notarization.
 *   - Free ad-hoc mode (default when no Apple Developer certificate is set):
 *     strips empty signing env vars and builds an ad-hoc signed `.app`, `.dmg`,
 *     and `-mac.zip` that runs on Apple Silicon and Intel Macs with zero paid
 *     Apple Developer account required.
 *
 * Requires `pnpm build` first (or use `pnpm package:mac`).
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SIGNING_ENV_KEYS = [
  "CSC_LINK",
  "CSC_KEY_PASSWORD",
  "CSC_NAME",
  "APPLE_ID",
  "APPLE_APP_SPECIFIC_PASSWORD",
  "APPLE_TEAM_ID",
  "APPLE_API_KEY",
  "APPLE_API_KEY_ID",
  "APPLE_API_ISSUER",
  "APPLE_KEYCHAIN",
  "APPLE_KEYCHAIN_PROFILE",
];

/**
 * Builds the `electron-builder` command arguments and sanitized environment for
 * signed vs. free ad-hoc macOS packaging.
 *
 * @param {Record<string, string | undefined>} [sourceEnv]
 * @param {string[]} [extraArgs]
 * @returns {{ mode: "signed" | "ad-hoc"; args: string[]; env: Record<string, string | undefined> }}
 */
export function buildMacPackagePlan(sourceEnv = process.env, extraArgs = []) {
  /** @type {Record<string, string | undefined>} */
  const env = { ...sourceEnv, NEXT_TELEMETRY_DISABLED: "1" };

  // Strip blank signing/notarization variables so unset GitHub Secrets never
  // pass `CSC_LINK=""` (which electron-builder misinterprets as the repo dir).
  for (const key of SIGNING_ENV_KEYS) {
    if (typeof env[key] === "string" && env[key].trim() === "") {
      delete env[key];
    }
  }

  const hasSignedCert = Boolean(env.CSC_LINK && env.CSC_LINK.trim());
  const baseArgs = ["exec", "electron-builder", "--mac", "--publish", "never"];

  if (hasSignedCert) {
    return {
      mode: "signed",
      args: [...baseArgs, "-c.forceCodeSigning=true", ...extraArgs],
      env,
    };
  }

  for (const key of SIGNING_ENV_KEYS) {
    delete env[key];
  }
  env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
  // electron-builder skips macOS signing on pull_request events unless this is
  // set. Ad-hoc signing uses identity "-", so PR preview builds can still be
  // sealed and pass `codesign --verify` without a Developer ID certificate.
  env.CSC_FOR_PULL_REQUEST = "true";

  return {
    mode: "ad-hoc",
    args: [
      ...baseArgs,
      "-c.mac.identity=-",
      "-c.mac.hardenedRuntime=false",
      "-c.mac.timestamp=none",
      "-c.mac.notarize=false",
      ...extraArgs,
    ],
    env,
  };
}

function main() {
  if (process.platform !== "darwin") {
    console.error("[package:mac] macOS packaging must run on macOS (local Mac or GitHub Actions macos-latest).");
    process.exit(1);
  }

  const plan = buildMacPackagePlan(process.env, process.argv.slice(2));
  console.log(
    plan.mode === "signed"
      ? "[package:mac] Packaging signed macOS installers (Developer ID)."
      : "[package:mac] Packaging free ad-hoc signed macOS installers (no Apple Developer cert required).",
  );

  const result = spawnSync("pnpm", plan.args, {
    cwd: process.cwd(),
    env: plan.env,
    stdio: "inherit",
  });

  if (result.error) {
    console.error("[package:mac] Failed to run electron-builder:", result.error);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
