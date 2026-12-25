import { spawn } from "node:child_process";

export function runElectronSmoke(command, args, { cwd, env, label }) {
  const child = spawn(command, args, {
    cwd,
    env: {
      ...process.env,
      ...env,
      MELLON_SMOKE_TEST: "1",
      MELLON_SMOKE_HOLD_MS: process.env.MELLON_SMOKE_HOLD_MS || "800",
      ELECTRON_ENABLE_LOGGING: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  return new Promise((resolve, reject) => {
    let output = "";
    let ready = false;
    const onData = (chunk) => {
      output = (output + chunk.toString("utf8")).slice(-40_000);
      ready ||= output.includes("[mellon-smoke] window-ready");
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);

    const timer = setTimeout(() => {
      output += "\nTimed out waiting for Electron to exit.\n";
      child.kill("SIGKILL");
    }, Number(process.env.MELLON_SMOKE_TIMEOUT_MS) || 90_000);

    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (ready && code === 0) return resolve();
      const tail = output.trim().split("\n").slice(-35).join("\n");
      reject(new Error(`${label} smoke failed (code=${code}, signal=${signal}, ready=${ready}).\n${tail}`));
    });
  });
}
