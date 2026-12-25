import { execFileSync } from "node:child_process";
import fs from "node:fs";

const DOCS_ONLY_PATTERNS = [
  /^docs\//,
  /^bench\//,
  /\.md$/i,
  /^LICENSE$/,
  /^\.gitignore$/,
];

const MAC_PACKAGING_PATTERNS = [
  /^electron\//,
  /^electron-builder\.yml$/,
  /^next\.config\.ts$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^public\/brand\//,
  /^build\//,
  /^scripts\/package-mac\.mjs$/,
  /^scripts\/smoke-packaged-mac\.mjs$/,
  /^scripts\/postbuild-standalone\.mjs$/,
  /^scripts\/mellon-ws-bridge\.cjs$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^\.github\/scripts\/ci-changes\.mjs$/,
];

function writeOutputs(outputs) {
  const outFile = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${v}`);
  console.log("[ci-changes]", outputs);
  if (outFile) {
    fs.appendFileSync(outFile, `${lines.join("\n")}\n`);
  }
}

function getChangedFiles(baseSha, headSha) {
  const output = execFileSync("git", ["diff", "--name-only", `${baseSha}...${headSha}`], {
    encoding: "utf8",
  });
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const eventName = process.env.GITHUB_EVENT_NAME || "";
const baseSha = process.env.PR_BASE_SHA || "";
const headSha = process.env.PR_HEAD_SHA || "HEAD";

// Pushes to main, manual dispatches, or missing PR SHAs fail open and run everything.
if (eventName !== "pull_request" || !baseSha) {
  writeOutputs({ code: "true", mac: "true" });
  process.exit(0);
}

try {
  const files = getChangedFiles(baseSha, headSha);
  if (files.length === 0) {
    writeOutputs({ code: "true", mac: "true" });
    process.exit(0);
  }

  const isDocsOnly = files.every((file) =>
    DOCS_ONLY_PATTERNS.some((pattern) => pattern.test(file)),
  );
  const touchesMac = files.some((file) =>
    MAC_PACKAGING_PATTERNS.some((pattern) => pattern.test(file)),
  );

  writeOutputs({
    code: isDocsOnly ? "false" : "true",
    mac: touchesMac ? "true" : "false",
  });
} catch (error) {
  console.warn("[ci-changes] Failed to resolve diff; failing open:", error instanceof Error ? error.message : error);
  writeOutputs({ code: "true", mac: "true" });
}
