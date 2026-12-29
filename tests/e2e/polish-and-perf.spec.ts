import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

test("Reader searches beyond 200 files, expands past 60 matches, and offers local PDF selection", async ({ page, request }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-reader-many-"));
  try {
    for (let i = 0; i < 220; i++) {
      const name = `file-${String(i).padStart(3, "0")}.txt`;
      fs.writeFileSync(path.join(dir, name), `File ${i}`);
    }
    fs.writeFileSync(path.join(dir, "zzz-target-beyond-200.md"), "# Beyond 200\n\nFound via server search.");
    const inspect = await request.post("/api/projects/inspect", { data: { path: dir } });
    expect(inspect.ok()).toBeTruthy();
    const { project: inspected } = await inspect.json();
    const project = { ...inspected, id: "reader-many-proj", addedAt: new Date().toISOString() };

    const wsRes = await request.post("/api/workspace", {
      data: {
        sessions: [{ id: "reader-many", title: "Reader discovery", agentId: "opencode", projectId: project.id, updatedAt: new Date().toISOString() }],
        activeSessionId: "reader-many",
      },
    });
    expect(wsRes.ok()).toBeTruthy();

    await page.addInitScript((active) => {
      localStorage.setItem("mellon-projects:v1", JSON.stringify([active]));
      localStorage.setItem("mellon-active-project:v1", active.id);
    }, project);

    await page.goto("/");
    await page.getByRole("button", { name: "Toggle split-pane mnemonic reader", exact: true }).click();
    await page.getByRole("tab", { name: "Project file" }).click();

    await expect(page.getByRole("button", { name: "Choose local PDF", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show more" })).toBeVisible();
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByRole("button", { name: "file-075.txt" })).toBeVisible();

    await page.getByLabel("Filter project files").fill("zzz-target-beyond-200");
    await expect(page.getByRole("button", { name: "zzz-target-beyond-200.md" })).toBeVisible();
    await page.getByRole("button", { name: "zzz-target-beyond-200.md" }).click();
    await expect(page.getByText("Found via server search.")).toBeVisible();
  } finally {
    await page.goto("about:blank");
    await request.patch("/api/workspace", {
      data: { preferences: { "mellon-projects:v1": [], "mellon-active-project:v1": null } },
    });
    await request.post("/api/workspace", { data: { sessions: [] } });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sidebar hides repetitive agent labels until multiple runtimes are used", async ({ page, request }) => {
  const now = new Date().toISOString();
  await request.post("/api/workspace", {
    data: {
      sessions: [
        { id: "same-1", title: "Hash tables", agentId: "opencode", updatedAt: now },
        { id: "same-2", title: "B-trees", agentId: "opencode", updatedAt: now },
      ],
      activeSessionId: "same-1",
    },
  });
  await page.goto("/");
  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByRole("button", { name: "Hash tables", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("img", { name: "OpenCode" })).toHaveCount(0);

  await request.post("/api/workspace", {
    data: {
      sessions: [
        { id: "same-1", title: "Hash tables", agentId: "opencode", updatedAt: now },
        { id: "same-2", title: "B-trees", agentId: "codex", updatedAt: now },
      ],
      activeSessionId: "same-1",
    },
  });
  await page.reload();
  await expect(sidebar.getByRole("img", { name: "OpenCode" })).toBeVisible();
  await expect(sidebar.getByRole("img", { name: "Codex" })).toBeVisible();
});

test("URL-backed non-sensitive navigation state restores pack filters and graph queue view", async ({ page, request }) => {
  const now = new Date().toISOString();
  await request.post("/api/workspace", {
    data: {
      sessions: [{ id: "nav-track", title: "Nav state", agentId: "opencode", updatedAt: now }],
      activeSessionId: "nav-track",
    },
  });

  await page.goto("/?panel=packs&packDifficulty=starter");
  const packsDialog = page.getByRole("dialog");
  await expect(packsDialog.getByText("Study Packs")).toBeVisible();
  await expect(packsDialog.getByRole("button", { name: "starter", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(page.url()).toContain("panel=packs");
  expect(page.url()).toContain("packDifficulty=starter");
  await page.keyboard.press("Escape");
  await expect(packsDialog).toBeHidden();
  expect(new URL(page.url()).search).toBe("");

  await page.goto("/?panel=graph&graphView=queue&graphMastery=due");
  const graphDialog = page.getByRole("dialog");
  await expect(graphDialog.getByText("Knowledge Graph", { exact: true })).toBeVisible();
  await expect(graphDialog.getByRole("button", { name: /Queue/i })).toHaveAttribute("aria-pressed", "true");
  expect(page.url()).toContain("graphView=queue");
  expect(page.url()).toContain("graphMastery=due");
});

test("perceived performance tracks slow provider readiness, first answer, large track reopen, and large graph", async ({ page, request }) => {
  const now = new Date().toISOString();
  const largeTrackTurns = Array.from({ length: 100 }, (_, i) => ({
    id: `reopen-turn-${i}`,
    role: "assistant",
    agentId: "opencode",
    sessionMode: "default",
    learningMode: "explain",
    prompt: `Large track question ${i + 1}`,
    answerMarkdown: `Answer ${i + 1} with invariant details.`,
    createdAt: now,
    elapsedSeconds: 1,
    isStreaming: false,
    thinkingSteps: [],
    toolCalls: [],
    rawWireEvents: [],
    sources: [],
    followUps: [],
    contextChunks: [],
  }));

  await request.post("/api/workspace", {
    data: {
      sessions: [
        { id: "small-track", title: "Quick track", agentId: "opencode", updatedAt: now },
        { id: "large-track", title: "Large 100-turn track", agentId: "opencode", updatedAt: now },
      ],
      activeSessionId: "small-track",
      turnsByTrack: {
        "small-track": [],
        "large-track": largeTrackTurns,
      },
    },
  });

  // Seed a 160-node knowledge graph to verify large-graph responsiveness.
  const pastIso = new Date(Date.now() - 86_400_000 * 3).toISOString();
  const nodes = Array.from({ length: 160 }, (_, i) => ({
    id: `concept-${i}`,
    label: `Concept ${i}`,
    summary: `Core invariant ${i}`,
    mastery: i % 3 === 0 ? "gap" : "practiced",
    trackIds: ["small-track"],
    projectIds: [],
    evidence: [],
    fsrs: {
      stability: 2,
      difficulty: 5,
      elapsedDays: 3,
      scheduledDays: 1,
      reps: 1,
      lapses: 0,
      state: 2,
      lastReview: pastIso,
      due: pastIso,
    },
    createdAt: pastIso,
    updatedAt: pastIso,
  }));
  const kgRes = await request.post("/api/knowledge-graph", {
    data: { graph: { updatedAt: now, nodes, edges: [] } },
  });
  expect(kgRes.ok()).toBeTruthy();

  try {
    // Simulate a slow provider model probe (350ms delay).
    await page.route("**/api/acp/models*", async (route) => {
      await new Promise((r) => setTimeout(r, 350));
      await route.continue();
    });

    await page.goto("/");
    const prompt = page.getByLabel("Study prompt");
    await expect(prompt).toBeEditable();

    // Cold start to composer should already be recorded while slow model probe is still in flight or shortly after.
    await expect.poll(async () => {
      return page.evaluate(() => window.__mellonPerf?.coldStartToComposerMs ?? null);
    }).not.toBeNull();

    await expect.poll(async () => {
      return page.evaluate(() => window.__mellonPerf?.modelReadinessMs ?? null);
    }, { timeout: 10_000 }).not.toBeNull();

    await prompt.fill("Explain cache invalidation");
    await prompt.press("Enter");
    await expect(page.getByText("Replay Agent Response")).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => {
      const { workspace } = await (await request.get("/api/workspace")).json();
      return workspace.turnsByTrack[workspace.activeSessionId]?.at(-1)?.streamEndSeq;
    }).toBeGreaterThan(0);

    await expect.poll(async () => {
      return page.evaluate(() => window.__mellonPerf?.firstAnswerMs ?? null);
    }).not.toBeNull();

    // Reopen the 100-turn track and verify reopen timing is captured.
    await page.getByRole("button", { name: "Large 100-turn track", exact: true }).click();
    await expect.poll(async () => {
      return page.evaluate(() => window.__mellonPerf?.lastTrackReopen ?? null);
    }).toMatchObject({ trackId: "large-track", turnCount: 100 });

    // Open the 160-node knowledge graph directly in Queue view and ensure it renders promptly.
    await page.goto("/?panel=graph&graphView=queue");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Knowledge Graph", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Review (160 due)" })).toBeVisible();
  } finally {
    await page.goto("about:blank");
    await request.post("/api/knowledge-graph", {
      data: {
        graph: { updatedAt: new Date().toISOString(), nodes: [], edges: [] },
        deletedNodeIds: nodes.map((n) => n.id),
      },
    });
    await request.post("/api/workspace", { data: { sessions: [], turnsByTrack: {} } });
  }
});
