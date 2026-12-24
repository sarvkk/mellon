import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildUploadedFontsCss,
  deleteUploadedFont,
  hasValidFontSignature,
  listUploadedFonts,
  readUploadedFontBinary,
  sanitizeFontFamilyName,
  saveUploadedFont,
} from "../src/lib/fonts-server";

test("custom fonts: validates magic bytes, sanitizes names, and persists upload/css/delete", async () => {
  assert.equal(hasValidFontSignature(Buffer.from("wOF2\x00\x00"), "woff2"), true);
  assert.equal(hasValidFontSignature(Buffer.from("not-a-font"), "woff2"), false);
  assert.equal(sanitizeFontFamilyName("Atkinson_Hyperlegible-Regular.woff2"), "Atkinson Hyperlegible Regular");

  const prevHome = process.env.MELLON_HOME;
  const tmpHome = await fsp.mkdtemp(path.join(os.tmpdir(), "mellon-fonts-test-"));
  process.env.MELLON_HOME = tmpHome;

  try {
    // Reject mismatched header
    const bad = await saveUploadedFont({
      originalFileName: "fake.woff2",
      buffer: Buffer.from("<html>not a font</html>"),
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.status, 400);

    // Accept valid WOFF2 header
    const woff2Bytes = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(32, 1)]);
    const saved = await saveUploadedFont({
      originalFileName: "Literata-Variable.woff2",
      buffer: woff2Bytes,
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;

    assert.equal(saved.font.family, "Literata Variable");
    assert.equal(saved.font.format, "woff2");

    const listed = await listUploadedFonts();
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.id, saved.font.id);

    const css = await buildUploadedFontsCss();
    assert.match(css, /font-family: "Literata Variable";/);
    assert.match(css, new RegExp(`/api/fonts/${saved.font.id}`));

    const bin = await readUploadedFontBinary(saved.font.id);
    assert.ok(bin);
    assert.equal(bin.buffer.length, woff2Bytes.length);

    const deleted = await deleteUploadedFont(saved.font.id);
    assert.equal(deleted, true);
    assert.equal((await listUploadedFonts()).length, 0);
  } finally {
    if (prevHome === undefined) delete process.env.MELLON_HOME;
    else process.env.MELLON_HOME = prevHome;
    await fsp.rm(tmpHome, { recursive: true, force: true });
  }
});
