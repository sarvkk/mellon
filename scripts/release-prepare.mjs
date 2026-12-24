// Runs during semantic-release's prepare step. In CI the platform matrix has
// already produced installers into ./release, so MELLON_PREBUILT=1 skips the
// rebuild; local releases still build and package for the host platform.
import { spawnSync } from "node:child_process";

if (process.env.MELLON_PREBUILT === "1") {
  const version = process.argv[2];
  if (!version || version !== process.env.MELLON_EXPECTED_RELEASE_VERSION) {
    throw new Error("Packaged installer version differs from the version selected for publishing.");
  }
  console.log("[release] Using installer artifacts prebuilt by the CI matrix.");
  process.exit(0);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    cwd: process.cwd(),
    env: process.env,
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("pnpm", ["build"]);
run("pnpm", ["exec", "electron-builder", "--publish", "never"]);
