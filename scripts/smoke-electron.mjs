#!/usr/bin/env node
/**
 * Electron launch -> window ready -> clean shutdown smoke test.
 * Requires `pnpm build` first. On headless Linux run under xvfb-run:
 *   xvfb-run -a pnpm smoke:electron
 */
import path from "node:path";
import { runElectronSmoke } from "./run-electron-smoke.mjs";

const root = process.cwd();
const launcher = path.join(root, "electron", "launch.cjs");
const dev = process.argv.includes("--dev");

try {
  await runElectronSmoke(process.execPath, [launcher, ...(dev ? ["--dev"] : [])], {
    cwd: root,
    label: "Electron",
  });
  console.log("[smoke] Electron launched, rendered window, and shut down cleanly.");
} catch (err) {
  console.error("[smoke]", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
