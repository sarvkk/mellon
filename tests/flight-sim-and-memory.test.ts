import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DAY_MS, createInitialFsrsState } from "@/lib/fsrs";
import type { KnowledgeGraphData } from "@/lib/knowledge-graph";
import {
  buildGraphMemoryContext,
  computeCalibrationStats,
} from "@/lib/learner-memory";
import {
  abortFlightSession,
  buildReconstructionStub,
  checkFlightRepair,
  extractTargetFunctions,
  generateSemanticMutations,
  parseGitDiffSummary,
  scanFlightCandidates,
  startFlightSession,
} from "@/lib/flight-sim";

test("calibration telemetry computes Brier score, accuracy buckets, and overconfident blind spots", () => {
  const now = Date.UTC(2026, 6, 1);
  const graph: KnowledgeGraphData = {
    version: 1,
    updatedAt: new Date(now).toISOString(),
    nodes: [
      {
        id: "memory-barriers",
        label: "Memory Barriers",
        summary: "Acquire/release ordering",
        mastery: "gap",
        trackIds: ["t1"],
        projectIds: [],
        evidence: [
          {
            trackId: "t1",
            turnId: "e1",
            mode: "quiz",
            timestamp: new Date(now - 2 * DAY_MS).toISOString(),
            outcome: "gap",
            confidence: 4, // Bet money (0.95) and missed (0) -> overconfident blind spot!
          },
          {
            trackId: "t1",
            turnId: "e2",
            mode: "quiz",
            timestamp: new Date(now - DAY_MS).toISOString(),
            outcome: "recalled",
            confidence: 3, // Solid (0.75) and passed (1)
          },
        ],
        updatedAt: new Date(now).toISOString(),
        fsrs: createInitialFsrsState(now - 5 * DAY_MS),
      },
      {
        id: "cache-lines",
        label: "Cache Lines",
        summary: "64-byte coherence granules",
        mastery: "mastered",
        trackIds: ["t1"],
        projectIds: [],
        evidence: [
          {
            trackId: "t1",
            turnId: "e3",
            mode: "quiz",
            timestamp: new Date(now - DAY_MS).toISOString(),
            outcome: "transferred",
            confidence: 4,
          },
        ],
        updatedAt: new Date(now).toISOString(),
        fsrs: { ...createInitialFsrsState(now), dueAt: new Date(now + 10 * DAY_MS).toISOString() },
      },
    ],
    edges: [
      {
        source: "cache-lines",
        target: "memory-barriers",
        relation: "prerequisite",
        trackIds: ["t1"],
        weight: 1,
      },
    ],
  };

  const stats = computeCalibrationStats(graph);
  assert.equal(stats.sampleCount, 3);
  assert.equal(stats.overconfidenceCount, 1);
  assert.equal(stats.highConfidenceTotal, 3);
  assert.equal(stats.overconfidencePct, 33);
  assert.equal(stats.blindSpots.length, 1);
  assert.equal(stats.blindSpots[0].conceptId, "memory-barriers");
  assert.ok(stats.calibrationScore !== null && stats.calibrationScore > 50 && stats.calibrationScore < 100);

  // Closed-loop KG-RAG memory brief retrieves matched concept + prerequisite + blind spot!
  const brief = buildGraphMemoryContext(graph, {
    prompt: "Explain memory barriers on ARM64",
    nowMs: now,
  });
  assert.ok(brief);
  assert.match(brief.promptSection, /Already solid.*Cache Lines/);
  assert.match(brief.promptSection, /Memory Barriers \[overconfident blind spot\]/);
  assert.match(brief.promptSection, /Calibration telemetry:/);
});

test("function extractor, semantic mutator, and reconstruction stub operate cleanly on source", () => {
  const src = [
    "export function clampRate(count: number, max: number): number {",
    "  if (count <= 0) {",
    "    return 0;",
    "  }",
    "  return Math.min(count, max);",
    "}",
  ].join("\n");

  const fns = extractTargetFunctions(src);
  assert.equal(fns.length, 1);
  assert.equal(fns[0].name, "clampRate");

  const mutations = generateSemanticMutations(src, "clampRate");
  assert.ok(mutations.length >= 2);
  assert.ok(mutations.some((m) => m.kind === "boundary-comparator"));
  assert.ok(mutations.some((m) => m.kind === "clamp-inversion"));

  const stub = buildReconstructionStub(src, "clampRate");
  assert.ok(stub);
  assert.equal(stub.symbol, "clampRate");
  assert.match(stub.mutatedContent, /throw new Error/);

  const diff = parseGitDiffSummary(
    "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n",
  );
  assert.equal(diff.length, 1);
  assert.equal(diff[0].file, "src/a.ts");
  assert.equal(diff[0].additions, 1);
  assert.equal(diff[0].deletions, 1);
});

test("real git-worktree Sabotage and Reconstruction flights isolate checkout, preserve node_modules, and verify fixes", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-flight-repo-"));
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-flight-home-"));
  const prevHome = process.env.MELLON_HOME;
  process.env.MELLON_HOME = homeDir;

  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: tmpRoot, env: gitEnv, encoding: "utf8" }).trim();

  try {
    git("init");
    fs.mkdirSync(path.join(tmpRoot, "src"), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, "node_modules", "sentinel.txt"), "do-not-delete", "utf8");
    fs.writeFileSync(path.join(tmpRoot, ".gitignore"), "node_modules/\n", "utf8");

    const originalSrc = [
      "export function clampRate(count, max) {",
      "  if (count <= 0) {",
      "    return 0;",
      "  }",
      "  return Math.min(count, max);",
      "}",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(tmpRoot, "src", "rate.mjs"), originalSrc, "utf8");
    fs.writeFileSync(
      path.join(tmpRoot, "rate.test.mjs"),
      [
        'import test from "node:test";',
        'import assert from "node:assert/strict";',
        'import { clampRate } from "./src/rate.mjs";',
        'test("clampRate enforces zero floor and max ceiling", () => {',
        "  assert.equal(clampRate(0, 5), 0);",
        "  assert.equal(clampRate(-3, 5), 0);",
        "  assert.equal(clampRate(3, 5), 3);",
        "  assert.equal(clampRate(12, 5), 5);",
        "});",
      ].join("\n"),
      "utf8",
    );

    git("add", "-A");
    git("commit", "-m", "initial");
    const headBefore = git("rev-parse", "HEAD");

    // Create an uncommitted file in the user's real checkout to verify isolation.
    fs.writeFileSync(path.join(tmpRoot, "wip.txt"), "user uncommitted work", "utf8");

    const scan = await scanFlightCandidates(tmpRoot);
    assert.equal(scan.isGit, true);
    assert.ok(scan.candidates.some((c) => c.relativePath === "src/rate.mjs"));

    // 1. Launch Sabotage Flight
    const flight = await startFlightSession({
      projectPath: tmpRoot,
      mode: "sabotage",
      targetFile: "src/rate.mjs",
      testCommand: "node --test rate.test.mjs",
    });
    assert.equal(flight.status, "active");
    assert.equal(flight.baselinePassed, true);
    assert.equal(flight.debrief, undefined, "sabotage details must stay hidden while active");
    assert.notEqual(flight.currentContent, originalSrc);
    assert.equal(fs.existsSync(flight.worktreePath), true);

    // User's real repo checkout and HEAD must remain untouched!
    assert.equal(fs.readFileSync(path.join(tmpRoot, "src", "rate.mjs"), "utf8"), originalSrc);
    assert.equal(fs.readFileSync(path.join(tmpRoot, "wip.txt"), "utf8"), "user uncommitted work");
    assert.equal(git("rev-parse", "HEAD"), headBefore);

    // Submitting a wrong patch fails real tests and keeps flight active.
    const failedCheck = await checkFlightRepair({
      flightId: flight.id,
      updatedContent: "export function clampRate() { return 999; }\n",
      hypothesis: "Wrong guess",
      confidence: 4,
    });
    assert.equal(failedCheck.passed, false);
    assert.equal(failedCheck.session.status, "active");
    assert.equal(failedCheck.session.attempts, 1);

    // Submitting the real fix passes tests, unmasks debrief, and removes the ephemeral worktree!
    const passedCheck = await checkFlightRepair({
      flightId: flight.id,
      updatedContent: originalSrc,
      hypothesis: "Boundary clamp invariant was broken",
      confidence: 3,
    });
    assert.equal(passedCheck.passed, true);
    assert.equal(passedCheck.session.status, "passed");
    assert.ok(passedCheck.session.debrief?.sabotageSummary);
    assert.equal(fs.existsSync(flight.worktreePath), false, "ephemeral worktree should be cleaned up");
    // CRITICAL: real repo's node_modules must NEVER be touched during worktree cleanup!
    assert.equal(fs.readFileSync(path.join(tmpRoot, "node_modules", "sentinel.txt"), "utf8"), "do-not-delete");

    // 2. Launch Surgical Reconstruction Flight + Abort/Forfeit
    const recon = await startFlightSession({
      projectPath: tmpRoot,
      mode: "reconstruct",
      targetFile: "src/rate.mjs",
      targetSymbol: "clampRate",
      testCommand: "node --test rate.test.mjs",
    });
    assert.equal(recon.status, "active");
    assert.match(recon.currentContent, /TODO\(flight-sim\)/);

    const aborted = await abortFlightSession({ flightId: recon.id, confidence: 2 });
    assert.equal(aborted.status, "aborted");
    assert.ok(aborted.debrief?.originalContent.includes("Math.min"));
    assert.equal(fs.existsSync(recon.worktreePath), false);
    assert.equal(fs.readFileSync(path.join(tmpRoot, "node_modules", "sentinel.txt"), "utf8"), "do-not-delete");
  } finally {
    if (prevHome === undefined) delete process.env.MELLON_HOME;
    else process.env.MELLON_HOME = prevHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});
