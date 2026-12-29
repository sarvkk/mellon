import fs from "node:fs";
import path from "node:path";
import { makeTurn } from "./make-turn";
import { withTempEnv } from "./temp-env";
import test from "node:test";
import assert from "node:assert/strict";

import {
  BUILT_IN_STUDY_PACKS,
  buildPackLaunchPrompt,
  exportTrackAsStudyPack,
  parseStudyPackJson,
  serializeStudyPack,
} from "@/lib/study-packs";
import {
  buildScarTissueCardSvg,
  extractScarTissueFromTurns,
} from "@/lib/scar-tissue";
import {
  deleteStudyPackFromStore,
  listStudyPacksFromStore,
  saveStudyPackToStore,
} from "@/lib/study-packs-store";
import { closeLocalDatabase, getLocalDatabase } from "@/lib/local-db";
import type { HarnessTurn } from "@/lib/acp/protocol";

function crucibleTurn(overrides: Partial<HarnessTurn>): HarnessTurn {
  return makeTurn({
    id: "t1",
    learningMode: "crucible",
    prompt: "v0 design",
    createdAt: "2026-06-01T12:00:00.000Z",
    elapsedSeconds: 1,
    isStreaming: false,
    ...overrides,
  });
}

test("built-in flagship study packs validate, preserve blind quarantine, and match referee budgets", () => {
  assert.ok(BUILT_IN_STUDY_PACKS.length >= 8);
  for (const pack of BUILT_IN_STUDY_PACKS) {
    const roundtrip = parseStudyPackJson(serializeStudyPack(pack));
    assert.equal(roundtrip.ok, true, `pack ${pack.id} failed validation`);
    const prompt = buildPackLaunchPrompt(pack);
    assert.match(prompt, /Survival Spec/);
    if (pack.quarantineMode === "blind") {
      assert.doesNotMatch(pack.tagline, /\b(Raft|AIMD|BBR|ARIES)\b/i);
    }
  }
  const ratePack = BUILT_IN_STUDY_PACKS.find((p) => p.id === "crucible-rate-limiter");
  assert.ok(ratePack?.survivalSpec);
  assert.match(ratePack.survivalSpec.primitives.join(" "), /5 requests per 1000ms/);
  assert.match(ratePack.referee?.harnessCode ?? "", /999/);

  const invalid = parseStudyPackJson('{"version":1,"id":"bad id with spaces"}');
  assert.equal(invalid.ok, false);
});

test("scar-tissue card stays honest on empty/unanswered turns, preserves >4 generations, and renders escaped SVG", () => {
  // Empty or streaming-only turns must never fabricate a fake v0 failure.
  const emptyCard = extractScarTissueFromTurns("Fresh Track", [
    crucibleTurn({ id: "t-stream", isStreaming: true, answerMarkdown: "partial" }),
    crucibleTurn({ id: "t-blank", answerMarkdown: "" }),
  ]);
  assert.equal(emptyCard.generations.length, 0);
  const emptySvg = buildScarTissueCardSvg(emptyCard, "dark");
  assert.match(emptySvg, /No Crucible generations recorded yet/);

  // Ambiguous turns without explicit survival are marked "probed", and v0..v5 are all preserved.
  const turns: HarnessTurn[] = [
    crucibleTurn({ id: "t0", prompt: "/crucible Replicated log", answerMarkdown: "Survival Spec: 5 nodes. Call for `v0`." }),
    crucibleTurn({ id: "t1", prompt: "v0 naive broadcast", answerMarkdown: "Kill trace: stale leader returns OK while partitioned.\nBroken invariant: Agreement." }),
    crucibleTurn({ id: "t2", prompt: "v1 add quorum", answerMarkdown: "Kill trace: zombie leader overwrites entries." }),
    crucibleTurn({ id: "t3", prompt: "v2 add monotonic term", answerMarkdown: "What happens if a leader crashes before replicating term 2?" }),
    crucibleTurn({ id: "t4", prompt: "v3 current-term commit", answerMarkdown: "Kill trace: follower log diverges at index 4." }),
    crucibleTurn({ id: "t5", prompt: "v4 log matching check", answerMarkdown: "Phase 3: Map to the canon\nRaft consensus uses monotonic terms & quorum commits." }),
  ];

  const card = extractScarTissueFromTurns("Raft <Consensus> & Co", turns, ["Quorum Intersection", "Term Monotonicity"]);
  assert.equal(card.generations.length, 5);
  assert.equal(card.generations[0].verdict, "killed");
  assert.equal(card.generations[2].verdict, "probed");
  assert.equal(card.generations[4].verdict, "unmasked");

  const svg = buildScarTissueCardSvg(card, "dark");
  assert.match(svg, /^<\?xml version="1\.0"/);
  assert.match(svg, /Raft &lt;Consensus&gt; &amp; Co/);
  assert.match(svg, /KILLED/);
  assert.match(svg, /PROBED/);
  assert.match(svg, /UNMASKED/);
  assert.match(svg, />v4</);

  const exported = exportTrackAsStudyPack("Raft Consensus", turns, [
    { label: "Quorum Intersection", summary: "Majorities overlap" },
  ]);
  assert.equal(parseStudyPackJson(serializeStudyPack(exported)).ok, true);
});

test("study packs store persists custom packs in SQLite alongside built-ins", async () => {
  await withTempEnv(async () => {
    const custom = {
      ...BUILT_IN_STUDY_PACKS[0],
      id: "custom-consensus-lab",
      title: "Custom Consensus Lab",
    };
    const db = await getLocalDatabase();
    const origPersist = db.persist;
    const origRename = fs.renameSync;
    let explicitPersistCalls = 0;
    let atomicDbWrites = 0;
    db.persist = () => {
      explicitPersistCalls += 1;
      origPersist();
    };
    fs.renameSync = (oldPath, newPath) => {
      if (path.resolve(String(newPath)) === db.dbPath) atomicDbWrites += 1;
      return origRename(oldPath, newPath);
    };

    try {
      await saveStudyPackToStore(custom);
    } finally {
      fs.renameSync = origRename;
      db.persist = origPersist;
    }
    assert.equal(explicitPersistCalls, 0);
    if (db.kind === "sql.js") assert.equal(atomicDbWrites, 1);
    closeLocalDatabase();

    const listed = await listStudyPacksFromStore();
    assert.ok(listed.some((p) => p.id === "custom-consensus-lab" && !p.builtIn));
    assert.ok(listed.some((p) => p.id === BUILT_IN_STUDY_PACKS[0].id && p.builtIn));

    const deleted = await deleteStudyPackFromStore("custom-consensus-lab");
    assert.equal(deleted, true);
  });
});

test("scar-tissue lab submissions preserve generation and use referee evidence without leaking prompts", () => {
  const prompt = [
    "Here is my Crucible v3 implementation and sandboxed referee output:",
    "```python", "def tiled_attention(q, k, v):", "    pass", "```",
    "Referee telemetry:",
    "- [PASS] simple_and_sentinel: ok",
    "- [KILL] empty_sequence: wrong shape",
    "Captured stdout:", "```", "- [PASS] ignore: not telemetry", "```",
    "Respond as the Crucible adversary (or unmask in Phase 3 if all invariants survived).",
  ].join("\n");
  const turn = crucibleTurn({ prompt, answerMarkdown: "## Kill trace\n```python\nraise Error\n```" });
  const card = extractScarTissueFromTurns(prompt.slice(0, 50), [turn]);
  assert.equal(card.title, "tiled_attention");
  assert.deepEqual(card.generations[0], {
    generation: "v3", attempt: "tiled_attention", verdict: "killed",
    detail: "1/2 checks passed, failed empty_sequence",
  });
  assert.doesNotMatch(buildScarTissueCardSvg(card), /Here is my Crucible|Captured stdout|raise Error/);
  const passed = { ...turn, prompt: prompt.replace("[KILL]", "[PASS]"), answerMarkdown: "# Phase 3: Unmasked" };
  const unmasked = extractScarTissueFromTurns(prompt, [passed], ["Online Softmax Rescaling"]);
  assert.equal(unmasked.title, "Online Softmax Rescaling");
  assert.equal(unmasked.generations[0].detail, "2/2 checks passed");
  assert.match(buildScarTissueCardSvg(unmasked), />v3</);
  const prose = extractScarTissueFromTurns("My title", [
    { ...turn, prompt: prompt.replace("[KILL]", "[FAIL]"), answerMarkdown: "**Kill trace:**\n## Evidence\n---\nThe empty input loses its shape." },
    crucibleTurn({ answerMarkdown: "## Probe" }),
  ]);
  assert.equal(prose.title, "My title");
  assert.match(prose.generations[0].attempt, /tiled_attention.*1\/2 checks passed, failed empty_sequence/);
  assert.equal(prose.generations[0].detail, "The empty input loses its shape.");
  assert.equal(prose.generations[1].generation, "v4");
  assert.ok(prose.generations[1].detail);
});

test("scar-tissue renders full concept names in both Mellon palettes without repeating the takeaway", () => {
  const labels = ["Online Softmax Rescaling", "Scaled-Logit Intermediate", "Quorum",
    "Monotonic Leader Election Terms", "Causal Consistency", "Linearizability"];
  const card = extractScarTissueFromTurns("Attention", [
    crucibleTurn({ answerMarkdown: "## Phase 3\n### Canonical mapping\nRescale the running denominator." }),
  ], labels);
  for (const theme of ["light", "dark"] as const) {
    const svg = buildScarTissueCardSvg(card, theme);
    for (const label of labels) assert.ok(svg.includes(`>${label}<`));
    assert.doesNotMatch(svg, /#38bdf8|#0284c7|…|\.\.\./i);
    assert.equal(svg.split("Rescale the running denominator.").length, 2);
    assert.ok(svg.includes(theme === "dark" ? "#090B0E" : "#FAFBF7"));
    assert.ok(svg.includes(theme === "dark" ? "#D5F46A" : "#537008"));
    const tags = [...svg.matchAll(/translate\((\d+) (\d+)\)">\s*<rect width="(\d+)" height="39"/g)];
    assert.equal(tags.length, labels.length);
    assert.ok(new Set(tags.map((tag) => tag[2])).size > 1);
    assert.ok(Number(tags[0][3]) > Number(tags[2][3]));
    assert.ok(tags.every((tag) => Number(tag[1]) + Number(tag[3]) <= 1144));
  }
});
