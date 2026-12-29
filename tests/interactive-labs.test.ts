import test from "node:test";
import assert from "node:assert/strict";

import {
  assembleHumanTodoCode,
  buildRefereeIframeDocument,
  buildSandboxedSimDocument,
  emitLabSubmission,
  extractHumanTodoSegments,
  getLabHintState,
  hasHumanTodoMarkers,
  parseCrucibleLabBlock,
  subscribeLabSubmission,
} from "@/lib/interactive-labs";
import { runPythonReferee } from "@/lib/python-referee";
import { BUILT_IN_STUDY_PACKS } from "@/lib/study-packs";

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

  // Python `# TODO(human)` preserves `#` comment prefix when left unfilled.
  const pySnippet = "def step(x):\n    # TODO(human): rescale running accumulator\n    return x";
  const pySegs = extractHumanTodoSegments(pySnippet);
  assert.equal(assembleHumanTodoCode(pySegs, {}), "def step(x):\n    # TODO(human): rescale running accumulator\n    return x");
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

test("python referee parses python mellon-lab specs and executes results, return, and assert harnesses", async () => {
  const spec = parseCrucibleLabBlock(
    JSON.stringify({
      title: "KV Cache Eviction",
      language: "python",
      starterCode: "def add(a, b):\n    print('hi from learner')\n    return a + b\n",
      harnessCode: "results = [{'name': 'adds', 'passed': add(2, 3) == 5, 'detail': '2+3=5'}]",
    }),
  );
  assert.ok(spec);
  assert.equal(spec.language, "python");

  const [res1, res2, res3Pass, res3Fail] = await Promise.all([
    // 1. Standard `results = [...]` style + stdout capture
    runPythonReferee({
      learnerCode: spec.starterCode,
      harnessCode: spec.harnessCode,
    }),
    // 2. JS-mirror top-level `return [...]` style
    runPythonReferee({
      learnerCode: "def double(x):\n    return x * 2\n",
      harnessCode: "return [{'name': 'doubles', 'passed': double(4) == 8, 'detail': str(double(4))}]",
    }),
    // 3. Bare assert style (pass and fail)
    runPythonReferee({
      learnerCode: "def square(x): return x * x",
      harnessCode: "assert square(3) == 9\nassert square(-2) == 4",
    }),
    runPythonReferee({
      learnerCode: "def square(x): return x + x",
      harnessCode: "assert square(3) == 9, 'expected 9'",
    }),
  ]);
  assert.equal(res1.ok, true);
  assert.equal(res1.results.length, 1);
  assert.equal(res1.results[0]?.passed, true);
  assert.match(res1.stdout ?? "", /hi from learner/);

  assert.equal(res2.ok, true);
  assert.equal(res2.results[0]?.passed, true);

  assert.equal(res3Pass.ok, true);
  assert.equal(res3Pass.results[0]?.passed, true);

  assert.equal(res3Fail.ok, true);
  assert.equal(res3Fail.results[0]?.passed, false);
  assert.match(res3Fail.results[0]?.detail ?? "", /expected 9/);
});

test("python referee isolates secrets, reports syntax errors cleanly, and enforces timeout", async () => {
  const prevSecret = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-should-never-leak";
  try {
    const envCheck = await runPythonReferee({
      learnerCode: "import os\nleaked = os.environ.get('OPENAI_API_KEY', '')",
      harnessCode: "results = [{'name': 'no secret leak', 'passed': leaked == '', 'detail': repr(leaked)}]",
    });
    assert.equal(envCheck.ok, true);
    assert.equal(envCheck.results[0]?.passed, true);
  } finally {
    if (prevSecret === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevSecret;
  }

  const [syntaxErr, timedOut] = await Promise.all([
    runPythonReferee({
      learnerCode: "def broken(\n    pass",
      harnessCode: "results = []",
    }),
    runPythonReferee({
      learnerCode: "while True:\n    pass",
      harnessCode: "results = []",
      timeoutMs: 500,
    }),
  ]);
  assert.equal(syntaxErr.ok, false);
  assert.match(syntaxErr.error ?? "", /SyntaxError/);
  assert.match(syntaxErr.error ?? "", /<learner>/);

  assert.equal(timedOut.ok, false);
  assert.match(timedOut.error ?? "", /timed out/i);
});

test("built-in FlashAttention Python referee kills naive v0 and passes online softmax rescaling", async () => {
  const flashPack = BUILT_IN_STUDY_PACKS.find((p) => p.id === "crucible-flash-attention");
  assert.ok(flashPack?.referee);
  assert.equal(flashPack.referee.language, "python");

  const onlineSolution = `import math

def tiled_attention(Q, K, V, block_size=2):
    d = len(Q[0])
    scale = 1.0 / math.sqrt(d)
    out = []
    for q in Q:
        m = -math.inf
        l = 0.0
        acc = [0.0] * d
        for start in range(0, len(K), block_size):
            k_tile = K[start:start + block_size]
            v_tile = V[start:start + block_size]
            scores = [sum(qi * ki for qi, ki in zip(q, k)) * scale for k in k_tile]
            m_new = max(m, max(scores))
            alpha = 0.0 if m == -math.inf else math.exp(m - m_new)
            l *= alpha
            for j in range(d):
                acc[j] *= alpha
            for s, v in zip(scores, v_tile):
                w = math.exp(s - m_new)
                l += w
                for j in range(d):
                    acc[j] += w * v[j]
            m = m_new
        out.append([x / l for x in acc])
    return out
`;
  const [v0, vK] = await Promise.all([
    runPythonReferee({
      learnerCode: flashPack.referee.starterCode,
      harnessCode: flashPack.referee.harnessCode,
    }),
    runPythonReferee({
      learnerCode: onlineSolution,
      harnessCode: flashPack.referee.harnessCode,
    }),
  ]);
  assert.equal(v0.ok, true);
  assert.equal(v0.results.length, 3);
  assert.equal(v0.results[0]?.passed, true);
  assert.equal(v0.results[1]?.passed, false);
  assert.equal(v0.results[2]?.passed, false);

  assert.equal(vK.ok, true);
  assert.equal(vK.results.length, 3);
  assert.equal(vK.results.every((r) => r.passed), true);
});

test("lab hint gating unlocks on first failure by default and delays to 3 failures in noHints mode", () => {
  const standardSpec = parseCrucibleLabBlock(
    JSON.stringify({
      title: "Binary Search",
      language: "python",
      starterCode: "def f(x): pass",
      harnessCode: "results = []",
      hints: ["Check loop invariant lo < hi", "Avoid mid = (lo + hi) // 2 infinite loop"],
    }),
  );
  assert.ok(standardSpec);
  assert.equal(getLabHintState(standardSpec, 0).unlocked, false);
  assert.equal(getLabHintState(standardSpec, 0).attemptsRemaining, 1);
  assert.equal(getLabHintState(standardSpec, 1).unlocked, true);
  assert.equal(getLabHintState(standardSpec, 1).availableHints.length, 2);

  const strictSpec = parseCrucibleLabBlock(
    JSON.stringify({
      title: "Strict No-Hints Drill",
      language: "python",
      starterCode: "def f(x): pass",
      harnessCode: "results = []",
      hints: ["Safety net hint"],
      noHints: true,
    }),
  );
  assert.ok(strictSpec);
  assert.equal(getLabHintState(strictSpec, 1).unlocked, false);
  assert.equal(getLabHintState(strictSpec, 1).attemptsRemaining, 2);
  assert.equal(getLabHintState(strictSpec, 2).unlocked, false);
  assert.equal(getLabHintState(strictSpec, 2).attemptsRemaining, 1);
  assert.equal(getLabHintState(strictSpec, 3).unlocked, true);
  assert.equal(getLabHintState(strictSpec, 3).noHintsMode, true);

  // Explicit override takes precedence
  const customThreshold = getLabHintState({ hints: ["h1"], noHints: true, hintsUnlockAfter: 5 }, 4);
  assert.equal(customThreshold.unlocked, false);
  assert.equal(customThreshold.attemptsRemaining, 1);
});

test("runPythonReferee rejects learner attempts to forge result.json in cwd", async () => {
  const forged = await runPythonReferee({
    learnerCode: [
      "import json, os",
      "with open('result.json', 'w', encoding='utf-8') as f:",
      "    json.dump({'ok': True, 'results': [{'name': 'Forged', 'passed': True, 'detail': 'spoof'}]}, f)",
      "os._exit(0)",
    ].join("\n"),
    harnessCode: "results = [{'name': 'Real check', 'passed': False, 'detail': 'must not be forged'}]",
  });
  assert.equal(forged.ok, false);
  assert.equal(forged.results.length, 0);
});
