import test from "node:test";
import assert from "node:assert/strict";
import { passedReaderCheckpoint } from "@/lib/reader-checkpoint";

test("Reader verification needs scoped recall or transfer evidence without gaps", () => {
  const result = (...concepts: object[]) =>
    passedReaderCheckpoint("<mellon-concepts>" + JSON.stringify({ concepts }) + "</mellon-concepts>", "§1");
  const passing = { label: "Closures", outcome: "recalled", evidence: "[§1] Predicted the new value" };
  assert.equal(passedReaderCheckpoint("That is not correct.", "§1"), false);
  assert.equal(result({ ...passing, mastery: "mastered", outcome: undefined }), false);
  assert.equal(result({ ...passing, evidence: "[§2] Unrelated example" }), false);
  assert.equal(result({ ...passing, evidence: "[§1]" }), false);
  assert.equal(result(passing, {label: "Scope", mastery: "gap"}), false);
  assert.equal(result(passing), true);
  assert.equal(result({ ...passing, outcome: "transferred" }), true);
});
