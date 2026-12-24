import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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
import { closeLocalDatabase } from "@/lib/local-db";
import type { HarnessTurn } from "@/lib/acp/protocol";

function makeTurn(overrides: Partial<HarnessTurn>): HarnessTurn {
  return {
    id: "t1",
    role: "assistant",
    agentId: "claude",
    sessionMode: "default",
    learningMode: "crucible",
    prompt: "v0 design",
    createdAt: "2026-06-01T12:00:00.000Z",
    elapsedSeconds: 1,
    isStreaming: false,
    thinkingSteps: [],
    toolCalls: [],
    answerMarkdown: "",
    sources: [],
    followUps: [],
    contextChunks: [],
    rawWireEvents: [],
    ...overrides,
  };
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
    makeTurn({ id: "t-stream", isStreaming: true, answerMarkdown: "partial" }),
    makeTurn({ id: "t-blank", answerMarkdown: "" }),
  ]);
  assert.equal(emptyCard.generations.length, 0);
  const emptySvg = buildScarTissueCardSvg(emptyCard, "dark");
  assert.match(emptySvg, /No Crucible generations recorded yet/);

  // Ambiguous turns without explicit survival are marked "probed", and v0..v5 are all preserved.
  const turns: HarnessTurn[] = [
    makeTurn({ id: "t0", prompt: "/crucible Replicated log", answerMarkdown: "Survival Spec: 5 nodes. Call for `v0`." }),
    makeTurn({ id: "t1", prompt: "v0 naive broadcast", answerMarkdown: "Kill trace: stale leader returns OK while partitioned.\nBroken invariant: Agreement." }),
    makeTurn({ id: "t2", prompt: "v1 add quorum", answerMarkdown: "Kill trace: zombie leader overwrites entries." }),
    makeTurn({ id: "t3", prompt: "v2 add monotonic term", answerMarkdown: "What happens if a leader crashes before replicating term 2?" }),
    makeTurn({ id: "t4", prompt: "v3 current-term commit", answerMarkdown: "Kill trace: follower log diverges at index 4." }),
    makeTurn({ id: "t5", prompt: "v4 log matching check", answerMarkdown: "Phase 3: Map to the canon\nRaft consensus uses monotonic terms & quorum commits." }),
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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-packs-"));
  const prevHome = process.env.MELLON_HOME;
  const prevDb = process.env.MELLON_DB_PATH;
  process.env.MELLON_HOME = tmp;
  process.env.MELLON_DB_PATH = path.join(tmp, "mellon.db");
  try {
    const custom = {
      ...BUILT_IN_STUDY_PACKS[0],
      id: "custom-consensus-lab",
      title: "Custom Consensus Lab",
    };
    await saveStudyPackToStore(custom);
    closeLocalDatabase();

    const listed = await listStudyPacksFromStore();
    assert.ok(listed.some((p) => p.id === "custom-consensus-lab" && !p.builtIn));
    assert.ok(listed.some((p) => p.id === BUILT_IN_STUDY_PACKS[0].id && p.builtIn));

    const deleted = await deleteStudyPackFromStore("custom-consensus-lab");
    assert.equal(deleted, true);
  } finally {
    closeLocalDatabase();
    if (prevHome === undefined) delete process.env.MELLON_HOME;
    else process.env.MELLON_HOME = prevHome;
    if (prevDb === undefined) delete process.env.MELLON_DB_PATH;
    else process.env.MELLON_DB_PATH = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
