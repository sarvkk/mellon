import assert from "node:assert/strict";
import test from "node:test";
import { accentForeground, contrastRatio, THEME_PRESETS } from "../src/lib/theme-presets";

test("custom accent labels use the more legible black or white foreground", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
  for (const brand of ["#112233", "#757575", "#767676", "#777777", "#abcdef", "#d5f46a"]) {
    assert.ok(contrastRatio(brand, accentForeground(brand)) >= 4.5, brand);
  }
});

for (const preset of THEME_PRESETS) {
  for (const mode of ["light", "dark"] as const) {
    test(`${preset.label} ${mode} keeps text readable across workspace surfaces`, () => {
      const { fg, muted, brand, brandContrast, canvas, surface, sidebar, message } = preset[mode];
      assert.equal(new Set([canvas, surface, sidebar]).size, 3);
      for (const text of [fg, muted, brand]) {
        for (const bg of [canvas, surface, sidebar, message]) {
          assert.ok(contrastRatio(text, bg) >= 4.5, `${text} on ${bg}`);
        }
      }
      assert.ok(contrastRatio(brandContrast, brand) >= 4.5);
    });
  }
}
