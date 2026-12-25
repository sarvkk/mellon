import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { resolveOnPath, splitPathEnv } from "@/lib/acp/binaries";

test("splitPathEnv handles quoted Windows PATH entries including spaces and semicolons", () => {
  const winPath =
    '"C:\\Program Files\\My Tools";;"C:\\Tools\\A;B\\bin";C:\\Windows\\System32;"";C:\\"Custom Dir"\\bin';
  assert.deepEqual(splitPathEnv(winPath, "win32"), [
    "C:\\Program Files\\My Tools",
    "C:\\Tools\\A;B\\bin",
    "C:\\Windows\\System32",
    "C:\\Custom Dir\\bin",
  ]);
});

test("resolveOnPath resolves explicit .exe and .cmd commands on Windows without double-appending PATHEXT", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-win-bin-"));
  try {
    const exePath = path.join(tmpDir, "codex.exe");
    const cmdPath = path.join(tmpDir, "copilot.cmd");
    fs.writeFileSync(exePath, "");
    fs.writeFileSync(cmdPath, "@echo off\r\n");

    const env = {
      PATH: tmpDir,
      PATHEXT: ".COM;.EXE;.BAT;.CMD",
    };

    assert.equal(
      await resolveOnPath("codex.exe", { platform: "win32", env }),
      exePath,
    );
    assert.equal(
      await resolveOnPath("copilot.cmd", { platform: "win32", env }),
      cmdPath,
    );
    // Explicit .cmd still resolves even if custom PATHEXT omits .CMD.
    assert.equal(
      await resolveOnPath("copilot.cmd", {
        platform: "win32",
        env: { PATH: tmpDir, PATHEXT: ".EXE" },
      }),
      cmdPath,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveOnPath resolves binaries inside quoted Windows PATH dirs with spaces and semicolons", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-win-quoted-"));
  try {
    const spaceDir = path.join(tmpRoot, "Program Files", "Mellon Tools");
    const semiDir = path.join(tmpRoot, "A;B", "bin");
    fs.mkdirSync(spaceDir, { recursive: true });
    fs.mkdirSync(semiDir, { recursive: true });

    const codexExe = path.join(spaceDir, "codex.exe");
    const copilotCmd = path.join(semiDir, "copilot.cmd");
    fs.writeFileSync(codexExe, "");
    fs.writeFileSync(copilotCmd, "@echo off\r\n");

    const env = {
      Path: `"${spaceDir}";"${semiDir}"`,
      PATHEXT: ".COM;.EXE;.BAT;.CMD",
    };

    assert.equal(await resolveOnPath("codex", { platform: "win32", env }), codexExe);
    assert.equal(await resolveOnPath("codex.exe", { platform: "win32", env }), codexExe);
    assert.equal(await resolveOnPath("copilot", { platform: "win32", env }), copilotCmd);
    assert.equal(await resolveOnPath("copilot.cmd", { platform: "win32", env }), copilotCmd);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("resolveOnPath on Windows skips extensionless POSIX shims and respects PATHEXT order", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-win-shim-"));
  try {
    // npm on Windows writes both an extensionless POSIX shell script and a .cmd wrapper.
    const posixShim = path.join(tmpDir, "copilot");
    const cmdShim = path.join(tmpDir, "copilot.cmd");
    const exeBin = path.join(tmpDir, "codex.exe");
    const cmdBin = path.join(tmpDir, "codex.cmd");
    fs.writeFileSync(posixShim, "#!/bin/sh\n");
    fs.writeFileSync(cmdShim, "@echo off\r\n");
    fs.writeFileSync(exeBin, "");
    fs.writeFileSync(cmdBin, "@echo off\r\n");

    const env = { PATH: tmpDir, PATHEXT: ".COM;.EXE;.BAT;.CMD" };

    assert.equal(await resolveOnPath("copilot", { platform: "win32", env }), cmdShim);
    assert.equal(await resolveOnPath("codex", { platform: "win32", env }), exeBin);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveOnPath on Windows resolves path-qualified commands with or without explicit extension", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-win-qual-"));
  try {
    const exePath = path.join(tmpDir, "agy.exe");
    fs.writeFileSync(exePath, "");

    assert.equal(
      await resolveOnPath(exePath, { platform: "win32", env: {} }),
      exePath,
    );
    assert.equal(
      await resolveOnPath(`"${exePath}"`, { platform: "win32", env: {} }),
      exePath,
    );
    assert.equal(
      await resolveOnPath(path.join(tmpDir, "agy"), {
        platform: "win32",
        env: { PATHEXT: ".EXE;.CMD" },
      }),
      exePath,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
