import assert from "node:assert/strict";
import test from "node:test";
import { indentSketch, isImplementationPrompt, workspacePromptForDrill } from "@/lib/drill-mode";

test("implementation tasks and signatures default to code, conceptual questions to prose", () => {
  for (const question of [
    "Implement rejection sampling", "Write a Monte Carlo TVD test", "Write an algorithm",
    "Show pseudocode", "Complete verify_draft(ids, probs)", "def predict", "fn main",
  ]) assert.ok(isImplementationPrompt(question), question);
  assert.ok(isImplementationPrompt("What comes next?", "verify_draft()"));
  for (const question of ["Explain the function of memory", "Why test assumptions?", "Describe a codec"]) {
    assert.equal(isImplementationPrompt(question), false, question);
  }
});

test("workspace prompts preserve the task and existing quiz instructions", () => {
  assert.equal(workspacePromptForDrill({ label: "Parity", prompt: { question: "Implement verify_draft(ids)" } }),
    "/code Parity: Implement verify_draft(ids)");
  assert.equal(workspacePromptForDrill({ label: "Parity", prompt: { question: "Why does it hold?" } }),
    "/quiz Test my recall and transfer on Parity: Why does it hold?");
});

test("Tab edits the caret or selected lines without touching the following line", () => {
  assert.deepEqual(indentSketch("a\nb", 2, 2, false), { text: "a\n  b", start: 4, end: 4 });
  assert.deepEqual(indentSketch("a\n  b", 3, 3, true), { text: "a\nb", start: 2, end: 2 });
  const block = indentSketch("a\nb\nc", 0, 4, false);
  assert.deepEqual(block, { text: "  a\n  b\nc", start: 2, end: 8 });
  assert.deepEqual(indentSketch(block.text, block.start, block.end, true), { text: "a\nb\nc", start: 0, end: 4 });
});
