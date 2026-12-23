#!/usr/bin/env node
/**
 * Electron launch -> window ready -> clean shutdown smoke test.
 * Requires `pnpm build` first. On headless Linux run under xvfb-run:
 *   xvfb-run -a pnpm smoke:electron
 */
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd();
const timeoutMs = Number(process.env.MELLON_SMOKE_TIMEOUT_MS) || 90_000;
const launcher = path.join(root, "electron", "launch.cjs");
const dev = process.argv.includes("--dev");

const child = spawn(process.execPath, [launcher, ...(dev ? ["--dev"] : [])], {
  cwd: root,
  env: {
    ...process.env,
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
  output += "\n[smoke] timed out — killing Electron\n";
  child.kill("SIGKILL");
}, timeoutMs);

child.on("error", (err) => {
  clearTimeout(timer);
  console.error("Failed to spawn Electron launcher:", err);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  clearTimeout(timer);
  const tail = output.trim().split("\n").slice(-25).join("\n");
  if (ready && code === 0) {
    console.log("[smoke] Electron launched, rendered window, and shut down cleanly.");
    process.exit(0);
  }
  console.error(`[smoke] Electron smoke failed (code=${code}, signal=${signal}, ready=${ready}).`);
  if (tail) console.error(tail);
  process.exit(1);
});
