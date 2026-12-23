import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { buildProjectStarters } from "@/lib/study-starters";
import { buildHandoffPrompt } from "@/lib/agent-handoff";
import {
  createWorkspaceCheckpoint,
  listWorkspaceCheckpoints,
  revertToCheckpoint,
} from "@/lib/checkpoints";
import { reduceTurnEvent, resetTurnForReplay } from "@/lib/client-runtime/reconcile";
import type { ProjectSummary } from "@/lib/projects";
import type { HarnessTurn } from "@/lib/acp/protocol";

function makeTurn(overrides: Partial<HarnessTurn> = {}): HarnessTurn {
  return {
    id: "turn-1",
    role: "assistant",
    agentId: "claude",
    sessionMode: "default",
    learningMode: "explain",
    prompt: "Explain closures",
    createdAt: new Date().toISOString(),
    elapsedSeconds: 0,
    isStreaming: false,
    thinkingSteps: [],
    toolCalls: [],
    answerMarkdown: "A closure captures its lexical environment.",
    sources: [],
    followUps: [],
    contextChunks: [],
    rawWireEvents: [],
    ...overrides,
  };
}

test("project-aware starters adapt to README, instructions, and skills", () => {
  const project: ProjectSummary = {
    id: "p1",
    name: "mellon",
    path: "/tmp/mellon",
    addedAt: new Date().toISOString(),
    skillNames: ["socratic-tutor", "tdd"],
    files: [
      { relativePath: "README.md", kind: "readme", sizeBytes: 1200 },
      { relativePath: "AGENTS.md", kind: "instructions", sizeBytes: 800 },
    ],
  };
  const starters = buildProjectStarters(project);
  assert.equal(starters.length, 4);
  assert.ok(starters.every((s) => s.basis === "project"));
  assert.ok(starters[0].title.includes("mellon"));
  assert.match(starters[0].prompt, /AGENTS\.md|skills/i);
  assert.match(starters[1].prompt, /git history/i);
  assert.match(starters[2].title, /README/);
  assert.ok(starters.some((s) => s.mode === "quiz"));
  assert.ok(starters.some((s) => s.mode === "code"));
  assert.deepEqual(buildProjectStarters(null), []);
});

test("agent handoff prompt serializes recent turns, mastery, mode, and note", () => {
  const prompt = buildHandoffPrompt({
    fromAgentId: "claude",
    toAgentId: "codex",
    learningMode: "quiz",
    turns: [
      makeTurn({ id: "t1", prompt: "Explain epoll", answerMarkdown: "Epoll is an event notification facility." }),
      makeTurn({ id: "t2", prompt: "Quiz me on edge-triggered mode", answerMarkdown: "Edge-triggered wakes once." }),
    ],
    concepts: [
      {
        id: "epoll",
        label: "epoll",
        summary: "",
        mastery: "practiced",
        trackIds: ["track-1"],
        projectIds: [],
        evidence: [],
        updatedAt: new Date().toISOString(),
      },
    ],
    note: "Focus on level-triggered vs edge-triggered.",
  });
  assert.match(prompt, /Claude Code/);
  assert.match(prompt, /Codex/);
  assert.match(prompt, /\/quiz tutor/);
  assert.match(prompt, /Explain epoll/);
  assert.match(prompt, /epoll \(practiced\)/);
  assert.match(prompt, /level-triggered vs edge-triggered/);
  assert.match(prompt, /one focused question/i);
});

test("hidden git-ref checkpoints snapshot and revert working tree edits without touching HEAD", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-checkpoints-"));
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  const runGit = (...args: string[]) =>
    execFileSync("git", args, { cwd: tmp, env: gitEnv, encoding: "utf8" }).trim();
  try {
    runGit("init");
    fs.writeFileSync(path.join(tmp, "app.ts"), "export const value = 1;\n", "utf8");
    fs.writeFileSync(path.join(tmp, "keep.ts"), "export const kept = true;\n", "utf8");
    runGit("add", "-A");
    runGit("commit", "-m", "initial");
    const headBefore = runGit("rev-parse", "HEAD");

    // Helper ensures checkpoint creation works through its own identity fallback.
    const checkpoint = await createWorkspaceCheckpoint(tmp, {
      trackId: "track-1",
      turnId: "turn-code-1",
      label: "Before /code turn",
    });
    assert.ok(checkpoint);
    assert.ok(checkpoint.id.startsWith("cp-"));
    assert.ok(checkpoint.ref.startsWith("refs/mellon/checkpoints/"));

    // Agent edits: modify tracked, delete tracked, add untracked.
    fs.writeFileSync(path.join(tmp, "app.ts"), "export const value = 2;\n", "utf8");
    fs.rmSync(path.join(tmp, "keep.ts"));
    fs.writeFileSync(path.join(tmp, "new-file.ts"), "export const added = 1;\n", "utf8");

    const listed = await listWorkspaceCheckpoints(tmp, 10);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, checkpoint.id);
    assert.equal(listed[0].trackId, "track-1");
    assert.equal(listed[0].turnId, "turn-code-1");
    assert.equal(listed[0].label, "Before /code turn");

    const reverted = await revertToCheckpoint(tmp, checkpoint.id);
    assert.ok(reverted.restoredFiles.includes("app.ts"));
    assert.ok(reverted.restoredFiles.includes("keep.ts"));
    assert.ok(reverted.deletedFiles.includes("new-file.ts"));
    assert.ok(reverted.safetyCheckpoint);
    assert.equal(fs.readFileSync(path.join(tmp, "app.ts"), "utf8"), "export const value = 1;\n");
    assert.equal(fs.readFileSync(path.join(tmp, "keep.ts"), "utf8"), "export const kept = true;\n");
    assert.equal(fs.existsSync(path.join(tmp, "new-file.ts")), false);
    // Branch history and HEAD stayed untouched; snapshots live in hidden refs.
    assert.equal(runGit("rev-parse", "HEAD"), headBefore);
    assert.equal(runGit("rev-list", "--count", "HEAD"), "1");
    const refs = runGit("for-each-ref", "--format=%(refname)", "refs/mellon/checkpoints/");
    assert.ok(refs.includes(checkpoint.ref));
    assert.ok(refs.split("\n").length >= 2); // includes safety checkpoint
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("checkpoint creation is a no-op outside git repositories", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-nogit-"));
  try {
    assert.equal(await createWorkspaceCheckpoint(tmp, { label: "nope" }), null);
    assert.deepEqual(await listWorkspaceCheckpoints(tmp), []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("turn reconciliation stores and clears hidden checkpoint metadata", () => {
  const turn = makeTurn();
  const checkpoint = {
    id: "cp-1",
    ref: "refs/mellon/checkpoints/cp-1",
    commit: "abc123",
    createdAt: new Date().toISOString(),
    label: "Before /code turn",
  };
  const result = reduceTurnEvent(turn, "checkpoint", checkpoint, "claude");
  assert.equal(result.turn.checkpoint?.id, "cp-1");
  const reset = resetTurnForReplay(result.turn);
  assert.equal(reset.checkpoint, undefined);
  assert.equal(reset.answerMarkdown, "");
  assert.equal(reset.isStreaming, true);
});

test("checkpoint pruning previews old unlinked refs and preserves linked snapshots", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-prune-checkpoints-"));
  const dated = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z",
    GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z",
  };
  const git = (...args: string[]) => execFileSync("git", args, {
    cwd: dir, env: dated, encoding: "utf8",
  }).trim();
  const prune = (...args: string[]) => execFileSync(process.execPath, [
    "scripts/prune-checkpoints.mjs", dir, ...args,
  ], { encoding: "utf8" });
  try {
    git("init");
    const tree = git("write-tree");
    const unlinked = git("commit-tree", tree, "-m", '{"label":"Manual checkpoint"}');
    const linked = git("commit-tree", tree, "-m", '{"trackId":"track-1"}');
    git("update-ref", "refs/mellon/checkpoints/cp-unlinked", unlinked);
    git("update-ref", "refs/mellon/checkpoints/cp-linked", linked);
    assert.match(prune(), /cp-unlinked/);
    assert.equal(git("rev-parse", "refs/mellon/checkpoints/cp-unlinked"), unlinked);
    assert.match(prune("--apply"), /1 unlinked checkpoint\(s\) removed/);
    assert.equal(git("for-each-ref", "--format=%(refname)", "refs/mellon/checkpoints/"),
      "refs/mellon/checkpoints/cp-linked");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
