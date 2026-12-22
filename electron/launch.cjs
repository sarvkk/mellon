const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const electronPath = require("electron");
const isDev = process.argv.includes("--dev") || process.env.ELECTRON_DEV === "1";

function readTrimmed(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8").trim();
  } catch {
    return "";
  }
}

function needsNoSandboxOnLinux(binaryPath) {
  if (process.platform !== "linux") return false;
  if (process.env.MELLON_FORCE_SANDBOX === "1") return false;

  const apparmorRestricted =
    readTrimmed("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1";
  const usernsDisabled =
    readTrimmed("/proc/sys/kernel/unprivileged_userns_clone") === "0";

  if (!apparmorRestricted && !usernsDisabled) return false;

  const sandboxPath = path.join(path.dirname(binaryPath), "chrome-sandbox");
  try {
    const stat = fs.statSync(sandboxPath);
    const isRootSuid = stat.uid === 0 && (stat.mode & 0o4000) !== 0;
    return !isRootSuid;
  } catch {
    return true;
  }
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (isDev) env.ELECTRON_DEV = "1";

const args = [];
if (needsNoSandboxOnLinux(electronPath)) {
  args.push("--no-sandbox");
}
args.push(".");

const child = spawn(electronPath, args, {
  cwd: path.resolve(__dirname, ".."),
  env,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
