import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

import { t3AntigravityCandidates } from "@/lib/acp/binaries";
import { buildMacPackagePlan } from "../scripts/package-mac.mjs";

const require = createRequire(import.meta.url);
const {
  hydrateMacProcessPath,
  mergePathEntries,
  parseShellPathOutput,
} = require("../electron/mac-env.cjs") as {
  hydrateMacProcessPath: (options?: {
    platform?: NodeJS.Platform;
    env?: Record<string, string | undefined>;
    homeDir?: string;
    readLoginPath?: () => string;
  }) => string;
  mergePathEntries: (lists: Array<string | string[]>, delimiter?: string) => string;
  parseShellPathOutput: (stdout: string) => string;
};

test("buildMacPackagePlan defaults to free ad-hoc signing and strips empty secrets", () => {
  const plan = buildMacPackagePlan(
    {
      PATH: "/usr/bin:/bin",
      CSC_LINK: "",
      CSC_KEY_PASSWORD: "   ",
      APPLE_ID: "",
      APPLE_APP_SPECIFIC_PASSWORD: "",
      APPLE_TEAM_ID: "",
    },
    ["--dir"],
  );

  assert.equal(plan.mode, "ad-hoc");
  assert.equal(plan.env.CSC_IDENTITY_AUTO_DISCOVERY, "false");
  assert.equal(plan.env.CSC_FOR_PULL_REQUEST, "true");
  assert.equal(plan.env.CSC_LINK, undefined);
  assert.equal(plan.env.CSC_KEY_PASSWORD, undefined);
  assert.equal(plan.env.APPLE_ID, undefined);
  assert.ok(plan.args.includes("-c.mac.identity=-"));
  assert.ok(plan.args.includes("-c.mac.hardenedRuntime=false"));
  assert.ok(plan.args.includes("-c.mac.timestamp=none"));
  assert.ok(plan.args.includes("-c.mac.notarize=false"));
  assert.ok(!plan.args.includes("-c.forceCodeSigning=true"));
  assert.equal(plan.args.at(-1), "--dir");
});

test("buildMacPackagePlan switches to signed mode when CSC_LINK is set", () => {
  const plan = buildMacPackagePlan({
    CSC_LINK: "base64-cert-data",
    CSC_KEY_PASSWORD: "secret",
    APPLE_ID: "",
  });

  assert.equal(plan.mode, "signed");
  assert.equal(plan.env.CSC_LINK, "base64-cert-data");
  assert.equal(plan.env.CSC_KEY_PASSWORD, "secret");
  assert.equal(plan.env.APPLE_ID, undefined);
  assert.ok(plan.args.includes("-c.forceCodeSigning=true"));
  assert.ok(!plan.args.includes("-c.mac.identity=-"));
});

test("mac-env hydrates login shell PATH and Homebrew fallbacks without duplicates", () => {
  assert.equal(
    parseShellPathOutput("Welcome to zsh\n__MELLON_PATH_START__/opt/homebrew/bin:/usr/bin__MELLON_PATH_END__\n"),
    "/opt/homebrew/bin:/usr/bin",
  );
  assert.equal(mergePathEntries(["/a:/b", "/b:/c", ["/c", "/d"]], ":"), "/a:/b:/c:/d");

  const macEnv: Record<string, string | undefined> = { PATH: "/usr/bin:/bin" };
  const hydrated = hydrateMacProcessPath({
    platform: "darwin",
    env: macEnv,
    homeDir: "/Users/tester",
    readLoginPath: () => "/Users/tester/.nvm/versions/node/v22/bin:/opt/homebrew/bin",
  });
  const parts = hydrated.split(":");
  assert.equal(parts[0], "/Users/tester/.nvm/versions/node/v22/bin");
  assert.ok(parts.includes("/opt/homebrew/bin"));
  assert.ok(parts.includes("/usr/local/bin"));
  assert.ok(parts.includes("/Users/tester/.local/bin"));
  assert.equal(parts.filter((p) => p === "/opt/homebrew/bin").length, 1);

  const linuxEnv: Record<string, string | undefined> = { PATH: "/usr/bin" };
  hydrateMacProcessPath({ platform: "linux", env: linuxEnv });
  assert.equal(linuxEnv.PATH, "/usr/bin");
});

test("linux packaging ships hicolor icon sizes that desktop themes actually index", () => {
  const builder = fs.readFileSync(path.join(process.cwd(), "electron-builder.yml"), "utf8");
  const linuxBlock = builder.split(/^mac:/m)[0] ?? "";
  assert.match(linuxBlock, /icon: build\/icons/);
  assert.doesNotMatch(linuxBlock, /icon: public\/brand\/app-icon\.png/);

  // hicolor index.theme on Ubuntu/GNOME lists apps up to 512x512, not 1024x1024.
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    const file = path.join(process.cwd(), "build", "icons", `${size}x${size}.png`);
    assert.equal(fs.existsSync(file), true, `${file} is required for Linux desktop icons`);
    const png = fs.readFileSync(file);
    assert.equal(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test("t3AntigravityCandidates resolves host darwin-arm64 binaries and ignores linux-x64", () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-mac-bin-"));
  try {
    const macRoot = path.join(tmpHome, ".t3", "tools", "antigravity-acp", "darwin-arm64");
    const macBin = path.join(macRoot, "versions", "1.2.3", "antigravity");
    const linuxBin = path.join(
      tmpHome,
      ".t3",
      "tools",
      "antigravity-acp",
      "linux-x64",
      "versions",
      "1.2.3",
      "antigravity",
    );
    fs.mkdirSync(path.dirname(macBin), { recursive: true });
    fs.mkdirSync(path.dirname(linuxBin), { recursive: true });
    fs.writeFileSync(path.join(macRoot, "active.json"), JSON.stringify({ releaseId: "1.2.3" }));
    fs.writeFileSync(macBin, "");
    fs.writeFileSync(linuxBin, "");

    const found = t3AntigravityCandidates("darwin", "arm64", tmpHome);
    assert.deepEqual(found, [macBin]);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
