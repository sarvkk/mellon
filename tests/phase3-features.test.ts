import { makeTurn } from "./make-turn";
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

function completedTurn(overrides: Partial<HarnessTurn> = {}): HarnessTurn {
  return makeTurn({
    isStreaming: false,
    answerMarkdown: "A closure captures its lexical environment.",
    ...overrides,
  });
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
      completedTurn({ id: "t1", prompt: "Explain epoll", answerMarkdown: "Epoll is an event notification facility." }),
      completedTurn({ id: "t2", prompt: "Quiz me on edge-triggered mode", answerMarkdown: "Edge-triggered wakes once." }),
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

function gitFor(cwd: string, extraEnv: Record<string, string> = {}) {
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    ...extraEnv,
  };
  return (...args: string[]) =>
    execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8" }).trim();
}

test("hidden git-ref checkpoints snapshot and revert working tree edits without touching HEAD", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-checkpoints-"));
  const runGit = gitFor(tmp);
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

test("checkpoint creation is a no-op outside git repositories and in bare repos", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-nogit-"));
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-bare-"));
  try {
    assert.equal(await createWorkspaceCheckpoint(tmp, { label: "nope" }), null);
    assert.deepEqual(await listWorkspaceCheckpoints(tmp), []);

    const bareGit = gitFor(bare);
    bareGit("init", "--bare");
    assert.deepEqual(await listWorkspaceCheckpoints(bare), []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(bare, { recursive: true, force: true });
  }
});

test("listWorkspaceCheckpoints parses multiline, JSON, plain-text, and empty messages in one for-each-ref call", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-cp-parse-"));
  const shimDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-git-shim-"));
  const origPath = process.env.PATH;
  const runGit = gitFor(tmp);
  try {
    runGit("init");
    fs.writeFileSync(path.join(tmp, "a.txt"), "hello\n", "utf8");
    runGit("add", "-A");
    runGit("commit", "-m", "init");
    const tree = runGit("write-tree");

    const addRef = (id: string, isoDate: string, message: string) => {
      const commit = execFileSync("git", ["commit-tree", tree, "-m", message], {
        cwd: tmp,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.com",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.com",
          GIT_AUTHOR_DATE: isoDate,
          GIT_COMMITTER_DATE: isoDate,
        },
      }).trim();
      runGit("update-ref", `refs/mellon/checkpoints/${id}`, commit);
      return commit;
    };

    const multilineMeta = {
      label: "Before\trefactor\nwith 100% detail\n\nline 4",
      trackId: "track-json",
      turnId: "turn-json",
      createdAt: "2026-01-01T00:00:04.000Z",
    };
    const c1 = addRef("cp-empty", "2026-01-01T00:00:01Z", "");
    const c2 = addRef("cp-plain", "2026-01-01T00:00:02Z", "plain text\nsecond line");
    const c3 = addRef("cp-json", "2026-01-01T00:00:03Z", JSON.stringify(multilineMeta, null, 2));
    const c4 = addRef(
      "cp-compact",
      "2026-01-01T00:00:04Z",
      JSON.stringify({ label: "Latest", trackId: "t2", turnId: "u2", createdAt: "2026-01-01T00:00:05.000Z" }),
    );

    const logFile = path.join(shimDir, "git.log");
    const useShim = process.platform !== "win32";
    if (useShim) {
      const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
      fs.writeFileSync(
        path.join(shimDir, "git"),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${logFile}"\nexec "${realGit}" "$@"\n`,
        { mode: 0o755 },
      );
      fs.writeFileSync(logFile, "", "utf8");
      process.env.PATH = `${shimDir}:${origPath ?? ""}`;
    }

    const all = await listWorkspaceCheckpoints(tmp, 0);
    assert.equal(all.length, 4);
    assert.deepEqual(all.map((cp) => cp.id), ["cp-compact", "cp-json", "cp-plain", "cp-empty"]);
    assert.equal(all[0].commit, c4);
    assert.equal(all[0].label, "Latest");
    assert.equal(all[1].commit, c3);
    assert.equal(all[1].label, multilineMeta.label);
    assert.equal(all[1].trackId, "track-json");
    assert.equal(all[1].turnId, "turn-json");
    assert.equal(all[1].createdAt, multilineMeta.createdAt);
    assert.equal(all[2].commit, c2);
    assert.equal(all[2].label, undefined);
    assert.equal(all[3].commit, c1);
    assert.equal(all[3].label, undefined);

    if (useShim) {
      const calls = fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean);
      assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["rev-parse", "for-each-ref"]);
      assert.match(calls[1], /--count=25\b/);
      fs.writeFileSync(logFile, "", "utf8");
    }

    const limited = await listWorkspaceCheckpoints(tmp, 2, { skipRepoCheck: true });
    assert.deepEqual(limited.map((cp) => cp.id), ["cp-compact", "cp-json"]);

    const fractional = await listWorkspaceCheckpoints(tmp, 2.9, { skipRepoCheck: true });
    assert.equal(fractional.length, 2);

    const nanLimit = await listWorkspaceCheckpoints(tmp, Number.NaN, { skipRepoCheck: true });
    assert.equal(nanLimit.length, 4);

    if (useShim) {
      const calls = fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean);
      assert.deepEqual(calls.map((c) => c.split(" ")[0]), ["for-each-ref", "for-each-ref", "for-each-ref"]);
      assert.match(calls[0], /--count=2\b/);
      assert.match(calls[1], /--count=2\b/);
      assert.match(calls[2], /--count=25\b/);
    }
  } finally {
    process.env.PATH = origPath;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(shimDir, { recursive: true, force: true });
  }
});

test("turn reconciliation stores and clears hidden checkpoint metadata", () => {
  const turn = completedTurn();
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
  const git = gitFor(dir, {
    GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z",
    GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z",
  });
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
