import { test, expect, type Page } from "@playwright/test";
import axe from "axe-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

async function auditPage(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    );
    // Wait briefly if a Sonner toast is mid-CSS-transition.
    const toasts = Array.from(document.querySelectorAll("[data-sonner-toast]"));
    if (toasts.some((el) => Number.parseFloat(getComputedStyle(el).opacity) < 0.99)) {
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  });
  const violations = await page.evaluate(async () => {
    const { violations: raw } = await window.axe.run();
    return raw
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.slice(0, 3).map((n) => n.html.slice(0, 140)),
      }));
  });
  expect(violations).toEqual([]);
}

test.beforeEach(async ({ request }) => {
  expect(
    (
      await request.post("/api/profile", {
        data: { profile: { onboardingCompleted: true, name: "E2E Learner" } },
      })
    ).ok(),
  ).toBeTruthy();
  expect((await request.post("/api/workspace", { data: { sessions: [] } })).ok()).toBeTruthy();
});

test.afterEach(async ({ request }) => {
  // Clean up seeded concepts & captures so sibling E2E specs start from an empty graph.
  const currentRes = await request.get("/api/knowledge-graph");
  if (currentRes.ok()) {
    const body = (await currentRes.json()) as { graph?: { nodes?: Array<{ id: string }> } };
    const ids = (body.graph?.nodes ?? []).map((n) => n.id);
    if (ids.length > 0) {
      await request.post("/api/knowledge-graph", {
        data: {
          graph: { version: 1, updatedAt: new Date().toISOString(), nodes: [], edges: [] },
          deletedNodeIds: ids,
        },
      });
    }
  }
  const capsRes = await request.get("/api/captures?status=all");
  if (capsRes.ok()) {
    const body = (await capsRes.json()) as { captures?: Array<{ id: string }> };
    for (const c of body.captures ?? []) {
      await request.delete(`/api/captures?id=${encodeURIComponent(c.id)}`);
    }
  }
});

test("all five workflows work end-to-end on desktop & mobile in light & dark modes", async ({
  page,
  request,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  const pastIso = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

  // 1. Seed a prerequisite chain with overdue nodes + a frontier node.
  const seedGraph = await request.post("/api/knowledge-graph", {
    data: {
      graph: {
        version: 1,
        updatedAt: pastIso,
        nodes: [
          {
            id: "logs",
            label: "Append-Only Logs",
            summary: "Durable sequential write log",
            mastery: "practiced",
            trackIds: ["seed"],
            projectIds: [],
            evidence: [],
            updatedAt: pastIso,
            fsrs: {
              stability: 1,
              difficulty: 5,
              reps: 1,
              lapses: 0,
              implicitCredit: 0,
              state: "review",
              lastReviewAt: pastIso,
              dueAt: pastIso,
            },
          },
          {
            id: "quorum",
            label: "Quorum Intersection",
            summary: "Any two majorities overlap",
            mastery: "practiced",
            trackIds: ["seed"],
            projectIds: [],
            evidence: [],
            updatedAt: pastIso,
            fsrs: {
              stability: 1,
              difficulty: 5,
              reps: 1,
              lapses: 0,
              implicitCredit: 0,
              state: "review",
              lastReviewAt: pastIso,
              dueAt: pastIso,
            },
          },
          {
            id: "raft-commit",
            label: "Current-Term Commit Rule",
            summary: "Leader only commits prior-term entries indirectly via current term",
            mastery: "practiced",
            trackIds: ["seed"],
            projectIds: [],
            evidence: [],
            updatedAt: pastIso,
            fsrs: {
              stability: 1,
              difficulty: 5,
              reps: 1,
              lapses: 0,
              implicitCredit: 0,
              state: "review",
              lastReviewAt: pastIso,
              dueAt: pastIso,
            },
          },
          {
            id: "log-compaction",
            label: "Log Compaction",
            summary: "Snapshotting prefix to bound log growth",
            mastery: "introduced",
            trackIds: ["seed"],
            projectIds: [],
            evidence: [],
            updatedAt: pastIso,
            fsrs: {
              stability: 10,
              difficulty: 5,
              reps: 0,
              lapses: 0,
              implicitCredit: 0,
              state: "new",
              lastReviewAt: pastIso,
              dueAt: futureIso,
            },
          },
        ],
        edges: [
          { source: "logs", target: "quorum", relation: "prerequisite", trackIds: ["seed"], weight: 1 },
          { source: "quorum", target: "raft-commit", relation: "prerequisite", trackIds: ["seed"], weight: 1 },
          { source: "raft-commit", target: "log-compaction", relation: "prerequisite", trackIds: ["seed"], weight: 1 },
        ],
      },
    },
  });
  expect(seedGraph.ok()).toBeTruthy();

  // Desktop Light (Ocean)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.addScriptTag({ content: axe.source });

  // Workflow 1: Review / FSRS / FIRe Triage banner + Knowledge Graph Queue + Frontier
  const reviewBanner = page.getByRole("region", {name: "Due recall review"});
  await expect(reviewBanner.getByText("3 due, 1 question", {exact: true})).toBeVisible();
  await expect(reviewBanner.getByRole("button", {name: "Start review"})).toBeEnabled();
  await auditPage(page);

  await page.getByRole("button", { name: /Knowledge Graph/i }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Study queue" }).click();
  await expect(page.getByRole("dialog").getByText(/3 due, 1 question in this batch/i)).toBeVisible();
  await expect(page.getByText(/Knowledge Frontier/i)).toBeVisible();
  await auditPage(page);

  // Keyboard shortcut isolation: pressing "/" inside modal must NOT leak or throw
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Workflow 2: Micro-Drill & Quick Capture Dialog (verify no overlap + FSRS grade + Capture)
  await page.getByRole("button", { name: /Study tools/i }).click();
  await page.getByRole("button", { name: /60s Drill & Capture/i }).click();
  const drillDialog = page.getByRole("dialog");
  await expect(drillDialog).toBeVisible();
  await expect(drillDialog.getByText("Current-Term Commit Rule", { exact: true })).toBeVisible();
  await auditPage(page);

  const recall = drillDialog.getByLabel("Recall attempt from memory");
  await recall.fill("A quorum must agree.");
  await drillDialog.getByRole("button", { name: /Reveal invariant/i }).click();
  await expect(recall).toBeHidden();
  await expect(drillDialog.getByText("A quorum must agree.")).toBeInViewport();
  await expect(drillDialog.getByRole("button", { name: /Easy/i })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("4");
  await expect(drillDialog.getByRole("button", {name:/Easy/i})).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(drillDialog.getByRole("status")).toContainText("2 prerequisites refreshed");

  await drillDialog.getByRole("tab", { name: /Capture/i }).click();
  await drillDialog.getByLabel("Snippet to capture").fill("Why does STEAL require undo logs before flush?");
  await drillDialog.getByLabel("Source label").fill("ARIES §3");
  await drillDialog.getByRole("button", { name: /^Save$/ }).click();
  await expect(drillDialog.getByText("Why does STEAL require undo logs before flush?")).toBeVisible();
  await auditPage(page);
  await page.keyboard.press("Escape");
  await expect(drillDialog).toBeHidden();

  // Workflow 3: Study Packs + Live Sandboxed Crucible Lab
  await page.getByRole("button", { name: /Study tools/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Study packs/i }).click();
  await expect(page.getByRole("heading", { name: /Study packs/i })).toBeVisible();
  await page.getByRole("button", {name: /Replicated State Log/}).click();
  await expect(page.getByText(/Blind Quarantine/i)).toBeVisible();
  await page.getByRole("button", { name: /Peek spoilers/i }).click();
  await expect(page.getByText("Quorum Intersection").first()).toBeVisible();
  await auditPage(page);

  // Switch to Rate Limiter pack and launch Live Lab (no API needed)
  await page.getByRole("button", { name: /Burst-Safe Rate Limiter/i }).click();
  await page.getByRole("button", { name: /Open live lab/i }).click();
  await expect(page.getByText(/Requirements/i)).toBeVisible();
  await page.getByRole("button", { name: /Run tests/i }).click();
  await expect(page.getByText(/2 of 3 tests passed/)).toBeVisible({ timeout: 10_000 });
  await auditPage(page);

  // Fix rate limiter to pass all 3 invariants in sandboxed iframe
  const editor = page.getByLabel("Crucible implementation editor");
  await editor.fill(`const state = new Map();
function allowRequest(key, nowMs) {
  const cap = 5;
  const rate = 5 / 1000;
  const entry = state.get(key) ?? { tokens: cap, last: nowMs };
  const elapsed = Math.max(0, nowMs - entry.last);
  entry.tokens = Math.min(cap, entry.tokens + elapsed * rate);
  entry.last = nowMs;
  if (entry.tokens < 1) { state.set(key, entry); return false; }
  entry.tokens -= 1;
  state.set(key, entry);
  return true;
}`);
  await page.getByRole("button", { name: /Run tests/i }).click();
  await expect(page.getByText("All tests passed")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button",{name:"Share card"})).toBeVisible();
  await expect(page.getByText("I passed a Mellon lab · https://mellonlab.space")).toBeVisible();
  await editor.fill("// changed after testing");
  await expect(page.getByText("All tests passed")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send to tutor" })).toBeDisabled();
  await editor.press("Escape");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByRole("button", {name: /Resume lab/}).click();
  await expect(editor).toHaveValue("// changed after testing");
  await page.getByText("Compare last two runs").click();
  const runs = page.locator("details[open] section");
  await expect(runs.first()).toContainText("tokens: cap");
  await expect(runs.first()).toContainText("Passed");
  await expect(runs.last()).toContainText("naive fixed window");
  await expect(runs.last()).toContainText("Failed");
  await expect(runs.first()).not.toContainText("// changed after testing");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Switch to Dark mode and test Workflow 4 (Mnemonic Reader + AI History Audit)
  await page.keyboard.press("Alt+t");
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.getByRole("button", { name: "Toggle split-pane mnemonic reader" }).click();
  await expect(page.getByLabel("Split-pane Mnemonic Reader")).toBeVisible();
  await page.getByRole("tab", { name: "Paste" }).click();
  await page.getByLabel("Pasted source title").fill("Raft §5.4");
  await page.getByLabel("Pasted study text").fill("# Safety\nA leader must hold all committed entries.\n\n## Commit Rule\nOnly commit current-term entries directly.");
  await page.getByRole("button", { name: "Open in reader" }).click();
  await expect(page.getByText("0/2 sections verified")).toBeVisible();
  await page.getByRole("button", { name: "Mark read" }).first().click();
  await expect(page.getByRole("button", { name: "Read", exact: true })).toBeVisible();
  await expect(page.getByText("0/2 sections verified")).toBeVisible();
  await auditPage(page);

  await page.getByRole("button", { name: "Toggle split-pane mnemonic reader" }).click();
  await page.getByRole("button", {name: /Continue reading/}).click();
  await expect(page.getByText("0/2 sections verified")).toBeVisible();

  // Open AI History Audit via Command Palette in Dark mode
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search commands/i).fill("Audit ChatGPT");
  await page.getByText(/Audit ChatGPT/i).click();
  await expect(page.getByRole("heading", { name: /AI History Audit/i })).toBeVisible();
  await page.getByRole("button", { name: /Paste JSON/i }).click();
  await page.getByLabel("Paste conversations JSON").fill(
    JSON.stringify([
      { title: "t1", messages: [{ role: "user", content: "Explain Kubernetes readiness probes again" }] },
      { title: "t2", messages: [{ role: "user", content: "Why does Kubernetes readiness probe fail with 502?" }] },
    ]),
  );
  await page.getByRole("button", { name: /Analyze pasted export/i }).click();
  await expect(page.getByText("Kubernetes readiness", { exact: true })).toBeVisible();
  await auditPage(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Workflow 5: Mobile (390x844) Light & Dark — verify mobile Reader/Tutor switch + Study tools popover + inline labs + Scar-Tissue Card
  const now = new Date().toISOString();
  expect(
    (
      await request.post("/api/workspace", {
        data: {
          sessions: [{ id: "lab-track", title: "Lab & Scar Track", agentId: "opencode", updatedAt: now }],
          turnsByTrack: {
            "lab-track": [
              {
                id: "t-lab-1",
                role: "assistant",
                agentId: "opencode",
                model: "replay",
                sessionMode: "default",
                learningMode: "crucible",
                prompt: "v0: fixed window counter",
                answerMarkdown: [
                  "**Survived**: basic cap within one second.",
                  "**Kill trace**: 5 requests at t=999ms and 5 at t=1001ms allow 10 in 2ms.",
                  "**Broken invariant**: boundary burst exceeds 5 req / 1000ms.",
                  "",
                  "```js",
                  "function refill(tokens, elapsedMs) {",
                  "  // TODO(human): refill tokens capped at 5",
                  "  return tokens;",
                  "}",
                  "```",
                  "",
                  "```mellon-sim",
                  "<div id='sim'>Token simulator ready</div>",
                  "```",
                ].join("\n"),
                createdAt: now,
                elapsedSeconds: 2,
                isStreaming: false,
                thinkingSteps: [],
                toolCalls: [],
                rawWireEvents: [],
                sources: [],
                followUps: [],
                contextChunks: [],
              },
            ],
          },
          activeSessionId: "lab-track",
        },
      })
    ).ok(),
  ).toBeTruthy();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.addScriptTag({ content: axe.source });

  // Verify inline HumanTodoLab and SandboxedMicroSim rendered in dark mode on mobile
  await expect(page.getByText(/Active Fill-In/i)).toBeVisible();
  await expect(page.getByText(/Interactive Micro-Simulation/i)).toBeVisible();
  await expect(page.locator("iframe[title='Mellon interactive micro-simulation']")).toBeVisible();
  await auditPage(page);

  // Switch back to Light mode on mobile & test mobile Study tools menu -> Scar-Tissue Card & Reader
  await page.keyboard.press("Alt+t");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: /Study tools/i }).click();
  await page.getByRole("button", { name: "Scar-Tissue Card" }).click();
  await expect(page.getByRole("heading", { name: /Scar-Tissue Card/i })).toBeVisible();
  await auditPage(page);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Study tools/i }).click();
  await page.getByRole("button", { name: "Mnemonic Reader" }).click();
  await expect(page.getByRole("tablist", { name: "Split-pane mobile view" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Reader" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Tutor" }).click();
  await expect(page.getByText(/Active Fill-In/i)).toBeVisible();
  await auditPage(page);

  // Verify /?prompt= survives workspace hydration (blast-radius regression)
  await page.goto("/?prompt=Verify%20prompt%20hydration%20survival");
  await expect(page.getByLabel("Study prompt")).toHaveValue("Verify prompt hydration survival");

  // Simulate the preload bridge without putting clipboard content in browser history.
  await page.addInitScript(() => {
    Object.defineProperty(window, "mellonDesktop", {
      value: {
        onCaptureClip(handler: (text: string) => void) {
          handler("Clipboard capture test");
          return () => {};
        },
      },
    });
  });
  await page.goto("/micro-drill?tab=capture");
  await expect(page.getByLabel("Snippet to capture")).toHaveValue("Clipboard capture test");

  await expect(page).toHaveURL(/\/micro-drill\?tab=capture$/);
  expect(pageErrors).toEqual([]);
});

test("an initial folder response cannot overwrite a typed path", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/projects/browse", async route => {
    await waiting;
    await route.fulfill({ json: { currentPath: "/initial", directories: [] } });
  });
  await page.goto("/");
  const started = page.waitForRequest("**/api/projects/browse");
  await page.getByRole("button", { name: "Link local project folder" }).click();
  await started;
  const input = page.getByLabel("Project folder", { exact: true });
  await input.fill("/my-project");
  const completed = page.waitForResponse("**/api/projects/browse");
  release();
  await completed;
  await expect(input).toHaveValue("/my-project");
  await expect(page.getByRole("button", { name: "Use this folder" })).toBeEnabled();
});

test("narrow Reader supports tab navigation with arrow keys", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle split-pane mnemonic reader" }).click();
  await page.setViewportSize({width: 390, height: 844});
  const panes = page.getByRole("tablist", { name: "Split-pane mobile view" });
  await panes.getByRole("tab", { name: "Reader" }).press("ArrowRight");
  await expect(panes.getByRole("tab", { name: "Tutor" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(panes.getByRole("tab", { name: "Reader" })).toBeFocused();
  const sources = page.getByRole("tablist", { name: "Reader source type" });
  await sources.getByRole("tab", {selected: true}).press("End");
  await expect(sources.getByRole("tab", { name: "Paste" })).toBeFocused();
  await expect(page.getByLabel("Pasted study text")).toBeVisible();
});

test("narrow packs separate authoring, restore edits and run a starter without a tutor", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const open = async () => {
    await page.getByRole("button", { name: /Study tools/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Study packs/i }).click();
  };
  await open();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("New pack")).toHaveCount(0);
  await dialog.getByRole("button", {name: /Will everyone fit/}).click();
  await expect(dialog.getByText(/Launching sends the exercise/)).toBeVisible();
  await dialog.getByRole("button", {name:"Back to packs"}).click();
  await dialog.getByRole("button", {name:"Manage packs"}).click();
  await dialog.getByRole("button", {name:"New pack"}).click();
  await dialog.getByLabel("Title", {exact:true}).fill("Unfinished exercise");
  await dialog.getByLabel("Tagline").fill("Save the draft");
  await page.keyboard.press("Escape");
  await open();
  await dialog.getByRole("button", {name:"Manage packs"}).click();
  await dialog.getByRole("button", {name:"New pack"}).click();
  await expect(dialog.getByLabel("Title", {exact:true})).toHaveValue("Unfinished exercise");
  await expect(dialog.getByLabel("Tagline")).toHaveValue("Save the draft");
  await dialog.getByRole("button", {name:"Discard draft"}).click();
  await dialog.getByRole("button", {name:"Study packs"}).click();
  await dialog.getByRole("button", {name: /Will everyone fit/}).click();
  await dialog.getByRole("button", {name:"Open live lab"}).click();
  await dialog.getByRole("button", {name:/Run tests/}).click();
  await expect(dialog.getByText("2 of 3 tests passed")).toBeVisible();
  await expect(dialog.getByText(/sending code and test output to a tutor/i)).toBeVisible();
  await dialog.getByRole("button", {name:"Reveal hint"}).click();
  await expect(dialog.getByText("How many seats remain when nine are taken?")).toBeVisible();
  await expect(dialog.getByText("Should equality count as a fit?")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("button", {name:/Resume lab/}).click();
  await expect(dialog.getByText("View tested code")).toBeVisible();
  await expect(dialog.getByText("How many seats remain when nine are taken?")).toBeVisible();
  await dialog.getByRole("button",{name:"Next hint"}).click();
  await expect(dialog.getByText("Should equality count as a fit?")).toBeVisible();
  await page.keyboard.press("Escape");
  await open();
  await dialog.getByRole("button",{name:/Check a grocery receipt/}).click();
  await dialog.getByRole("button",{name:"Open live lab"}).click();
  await dialog.getByRole("button",{name:/Run tests/}).click();
  await expect(dialog.getByText("1 of 3 tests passed")).toBeVisible();
  const editor = page.getByLabel("Crucible implementation editor");
  const editorFrame = dialog.locator("div.resize-y").filter({ has: editor });
  await expect(editorFrame).toBeVisible();
  const borderBeforeFocus = await editorFrame.evaluate((el) => getComputedStyle(el).borderTopColor);
  await editor.focus();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveCSS("outline-style", "none");
  await expect(editorFrame).not.toHaveCSS("border-top-color", borderBeforeFocus);
  await editor.fill("function total(prices) { return prices.reduce((sum, price) => sum + price, 0); }");
  await dialog.getByRole("button",{name:/Run tests/}).click();
  await expect(dialog.getByText("All tests passed")).toBeVisible();
});

test("weekly review distinguishes attempts from self-ratings and resets counts only", async ({page, request}) => {
  const now = new Date().toISOString();
  const node = {id:"boundary", label:"Boundary checks", mastery:"practiced", summary:"",
    updatedAt:now, trackIds:[], projectIds:[], evidence:[
      {turnId:"practice", trackId:"t", timestamp:now, mode:"quiz", outcome:"transferred", note:"Applied to a new example"},
      {turnId:"review-1", trackId:"t", timestamp:now, mode:"quiz", outcome:"transferred", note:"Self-rated example"},
    ]};
  await request.post("/api/knowledge-graph", {data:{graph:{version:1,updatedAt:now,nodes:[node],edges:[]}}});
  await page.addInitScript(() => {
    const day = Math.floor(Date.now() / 86_400_000);
    localStorage.setItem("mellon-learning-counts:v1", JSON.stringify([{ day, attempts: 1 }]));
  });
  await page.goto("/");
  await page.keyboard.press("Alt+t");
  await page.getByRole("button",{name:/Study tools/i}).click();
  await page.getByRole("button",{name:"Weekly review"}).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Applied to a new example");
  await expect(dialog).not.toContainText("Self-rated example");
  await dialog.getByText("Local counts", {exact:true}).click();
  await expect(dialog.locator("dd").first()).toHaveText("1");
  await dialog.getByText("Reset local counts").click();
  await dialog.getByText("Confirm reset").click();
  await expect(dialog.locator("dd").first()).toHaveText("0");
  await expect(dialog).toContainText("Applied to a new example");
  await dialog.getByText("Practice Boundary checks").click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await expect(page.getByRole("article").last()).toContainText(/new application/);
});

test("Reader restores the visible section after a reload without marking it verified", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button", {name:"Toggle split-pane mnemonic reader"}).click();
  await page.getByRole("tab",{name:"Paste"}).click();
  await page.getByLabel("Pasted source title").fill("Tides");
  const chapters = Array.from({length:5}, (_, i) => "## Tide " + i + "\n" + "A wave crosses the bay. ".repeat(120));
  await page.getByLabel("Pasted study text").fill(chapters.join("\n\n"));
  await page.getByRole("button",{name:"Open in reader"}).click();
  const reader = page.getByLabel("Split-pane Mnemonic Reader");
  await expect(reader.getByText(/Checkpoints send/)).toBeVisible();
  await expect(reader.getByText(/A wave crosses the bay/).first()).toBeVisible();
  await reader.getByRole("article").nth(2).evaluate(el => el.scrollIntoView({block:"start"}));
  await expect.poll(() => page.evaluate(() => {
    const item = JSON.parse(localStorage.getItem("mellon-return:v1:all:reader") ?? "null");
    return item?.task.sectionId === item?.task.doc.sections[2].id && !!item;
  })).toBe(true);
  await page.reload();
  await page.getByRole("button",{name:/Continue reading.*Tides/}).click();
  await expect(reader.getByText("Tide 2", {exact:true})).toBeInViewport();
  await expect(reader.getByText("0/5 sections verified")).toBeVisible();
});
