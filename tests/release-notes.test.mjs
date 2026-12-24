import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { generateNotes, prepare } from "../scripts/release-notes.mjs";

test("publish only the prepared version and keep one changelog entry", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "mellon-notes-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = path.join(cwd, "CHANGELOG.md");
  const entry = "## [0.2.0](compare)\n\n### Features\n\n- Search";
  const original = `# Changelog\n\n${entry}\n\n## [0.1.0](older)\n\n- Previous\n`;
  await writeFile(file, original);
  const context = { cwd, nextRelease: { version: "0.2.0", notes: entry }, logger: console };
  assert.equal(await generateNotes({}, context), entry);
  await prepare({}, context);
  assert.equal(await readFile(file, "utf8"), original);

  context.nextRelease = { version: "0.2.1", notes: "## [0.2.1](newer)\n\n- Fix" };
  await prepare({}, context);
  assert.equal(await readFile(file, "utf8"), original.replace(entry, `${context.nextRelease.notes}\n\n${entry}`));
});
