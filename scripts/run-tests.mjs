import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const testsDir = path.join(root, "tests");

if (!fs.existsSync(testsDir)) {
  console.log("No tests/ directory found.");
  process.exit(0);
}

const testFiles = fs
  .readdirSync(testsDir)
  .filter((f) => f.endsWith(".test.ts") || f.endsWith(".test.mjs"))
  .map((f) => path.join(testsDir, f));

if (testFiles.length === 0) {
  console.log("No *.test.ts files found.");
  process.exit(0);
}

const loaderUrl = pathToFileURL(path.join(root, "scripts", "ts-test-loader.mjs")).href;
const registerCode = `import { register } from "node:module"; register(${JSON.stringify(loaderUrl)}, { parentURL: import.meta.url, data: { useEsbuild: true } });`;
const importFlag = `data:text/javascript,${encodeURIComponent(registerCode)}`;

const res = spawnSync(
  process.execPath,
  ["--import", importFlag, "--test", ...testFiles],
  { stdio: "inherit", cwd: root },
);
process.exit(res.status ?? 1);
