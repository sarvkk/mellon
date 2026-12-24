import test from "node:test";
import assert from "node:assert/strict";

import {
  assembleHumanTodoCode,
  buildRefereeIframeDocument,
  buildSandboxedSimDocument,
  emitLabSubmission,
  extractHumanTodoSegments,
  hasHumanTodoMarkers,
  parseCrucibleLabBlock,
  subscribeLabSubmission,
} from "@/lib/interactive-labs";

test("TODO(human) parser splits scaffold and editable slots and reassembles indented answers", () => {
  const snippet = [
    "function allow(tokens, elapsed) {",
    "  // TODO(human): refill tokens capped at capacity",
    "  if (tokens < 1) return false;",
    "  return true;",
    "}",
  ].join("\n");

  assert.equal(hasHumanTodoMarkers(snippet), true);
  assert.equal(hasHumanTodoMarkers("const x = 1;"), false);

  const segments = extractHumanTodoSegments(snippet);
  assert.equal(segments.length, 3);
  assert.equal(segments[1].kind, "todo");
  assert.equal(segments[1].indent, "  ");
  assert.match(segments[1].hint, /refill tokens/);

  const assembled = assembleHumanTodoCode(segments, {
    [segments[1].id]: "tokens = Math.min(5, tokens + elapsed);",
  });
  assert.match(assembled, /  tokens = Math\.min\(5, tokens \+ elapsed\);/);
  assert.doesNotMatch(assembled, /TODO\(human\)/);

  // Trailing inline TODO(human) comments must also produce editable slots (never 0/0).
  const trailing = "function f() {\n  const limit = 0; // TODO(human): set rate cap\n  return limit;\n}";
  assert.equal(hasHumanTodoMarkers(trailing), true);
  const trailingSegs = extractHumanTodoSegments(trailing);
  const todoSlots = trailingSegs.filter((s) => s.kind === "todo");
  assert.equal(todoSlots.length, 1);
  assert.equal(todoSlots[0].initialValue, "const limit = 0;");
  assert.match(todoSlots[0].hint, /set rate cap/);
});

test("sandboxed micro-sim and Crucible referee documents enforce strict no-network CSP", () => {
  const simDoc = buildSandboxedSimDocument("<div><button>Step</button></div>", "light");
  assert.match(simDoc, /default-src 'none'/);
  assert.match(simDoc, /color-scheme: light;/);
  assert.match(simDoc, /<button>Step<\/button>/);
  const darkSimDoc = buildSandboxedSimDocument("<div>Dark</div>", "dark");
  assert.match(darkSimDoc, /color-scheme: dark;/);

  const lab = parseCrucibleLabBlock(
    JSON.stringify({
      title: "Rate Limiter Lab",
      starterCode: "function f() { return 1; }",
      harnessCode: "return [{ name: 'ok', passed: f() === 1, detail: '1' }];",
    }),
  );
  assert.ok(lab);
  const refDoc = buildRefereeIframeDocument("run-1", 'const tag = "</script>";\n' + lab.starterCode, lab.harnessCode);
  assert.match(refDoc, /default-src 'none'/);
  assert.doesNotMatch(refDoc, /new Function/);
  assert.doesNotMatch(refDoc, /unsafe-eval/);
  assert.doesNotMatch(refDoc, /const tag = "<\/script>"/);
  assert.match(refDoc, /mellon-referee-result/);
  assert.match(refDoc, /run-1/);
});

test("lab submission event bus delivers prompt text to active subscriber and unsubscribes cleanly", () => {
  const received: string[] = [];
  const unsub = subscribeLabSubmission((p) => received.push(p));
  assert.equal(emitLabSubmission("v1 attempt"), true);
  assert.deepEqual(received, ["v1 attempt"]);
  unsub();
  assert.equal(emitLabSubmission("v2 attempt"), false);
  assert.deepEqual(received, ["v1 attempt"]);
});
