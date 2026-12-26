import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { discoverProjectPythonVenvs, runPythonReferee } from "@/lib/python-referee";
import { BUILT_IN_STUDY_PACKS } from "@/lib/study-packs";

describe("Python project venv discovery & flagship Python labs", () => {
  it("discovers valid virtualenvs with pyvenv.cfg inside a project directory", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-venv-test-"));
    try {
      const venvDir = path.join(tmp, ".venv");
      const binDir = path.join(venvDir, process.platform === "win32" ? "Scripts" : "bin");
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(venvDir, "pyvenv.cfg"), "home = /usr/bin\n", "utf8");
      const pyBin = path.join(binDir, process.platform === "win32" ? "python.exe" : "python3");
      fs.writeFileSync(pyBin, "", "utf8");

      // A decoy directory named `venv` without pyvenv.cfg must be ignored.
      fs.mkdirSync(path.join(tmp, "venv", "bin"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "venv", "bin", "python3"), "", "utf8");

      const found = discoverProjectPythonVenvs(tmp);
      assert.equal(found.length, 1);
      assert.equal(found[0].id, ".venv");
      assert.equal(found[0].pythonBin, pyBin);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("LSM-Tree and Congestion Control flagship packs include working Python referees", async () => {
    const lsm = BUILT_IN_STUDY_PACKS.find((p) => p.id === "crucible-lsm-tree");
    const tcp = BUILT_IN_STUDY_PACKS.find((p) => p.id === "crucible-tcp-congestion");
    assert.ok(lsm?.referee && lsm.referee.language === "python");
    assert.ok(tcp?.referee && tcp.referee.language === "python");

    // Starter code for both should run cleanly and fail at least one invariant (productive friction).
    const lsmRes = await runPythonReferee({
      learnerCode: lsm.referee.starterCode,
      harnessCode: lsm.referee.harnessCode,
    });
    assert.equal(lsmRes.ok, true);
    assert.ok(lsmRes.results.length >= 3);
    assert.ok(lsmRes.results.some((r) => !r.passed));

    const tcpRes = await runPythonReferee({
      learnerCode: tcp.referee.starterCode,
      harnessCode: tcp.referee.harnessCode,
    });
    assert.equal(tcpRes.ok, true);
    assert.ok(tcpRes.results.length >= 3);
    assert.ok(tcpRes.results.some((r) => !r.passed));
  });
});
