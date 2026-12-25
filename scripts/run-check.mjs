import { spawn } from "node:child_process";

const TASKS = [
  { name: "typecheck", args: ["typecheck"] },
  { name: "lint", args: ["lint"] },
  { name: "knip", args: ["knip"] },
  { name: "test", args: ["test"] },
];

const pnpmBin = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const startedAt = Date.now();

function runTask({ name, args }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(pnpmBin, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("error", (error) => {
      resolve({
        name,
        code: 1,
        durationMs: Date.now() - t0,
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
      });
    });

    child.on("close", (code) => {
      resolve({
        name,
        code: code ?? 1,
        durationMs: Date.now() - t0,
        stdout,
        stderr,
      });
    });
  });
}

const results = await Promise.all(TASKS.map(runTask));
const totalMs = Date.now() - startedAt;

let failed = false;
for (const res of results) {
  const status = res.code === 0 ? "PASS" : "FAIL";
  const sec = (res.durationMs / 1000).toFixed(2);
  console.log(`[check] ${status} ${res.name} (${sec}s)`);
  if (res.code !== 0) {
    failed = true;
    if (res.stdout.trim()) process.stdout.write(`${res.stdout.trim()}\n`);
    if (res.stderr.trim()) process.stderr.write(`${res.stderr.trim()}\n`);
  }
}

console.log(`[check] Completed ${results.length} checks in ${(totalMs / 1000).toFixed(2)}s`);
process.exit(failed ? 1 : 0);
