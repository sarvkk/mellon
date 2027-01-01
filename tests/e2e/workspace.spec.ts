import { test, expect, type Page } from "@playwright/test";

async function expectComposer(page: Page) {
  await expect(page.getByLabel("Study prompt")).toBeEditable();
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function sendPrompt(page: Page, prompt: string) {
  const textarea = page.locator("textarea").first();
  await expect(textarea).toBeVisible();
  await textarea.fill(prompt);
  await textarea.press("Enter");
}

test.beforeEach(async ({ request }) => {
  // Each test gets a clean server workspace and learner profile (isolated temp home per E2E run).
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: true } },
  })).ok()).toBeTruthy();
  const res = await request.post("/api/workspace", {
    data: { sessions: [], drafts: [], draftsByTrack: {}, composerDraft: "", activeSessionId: "" },
  });
  expect(res.ok()).toBeTruthy();
});

test("skipping the welcome leaves three editable examples without requiring setup", async ({ page, request }) => {
  await request.post("/api/profile", {data: {profile: {onboardingCompleted: false, focusTopics: []}}});
  await request.post("/api/workspace", {data: {sessions: [], drafts: [], draftsByTrack: {}, composerDraft: "", selectedModels: {}}});
  await page.route("**/api/knowledge-graph", route => route.fulfill({ json: { graph: {version: 1, nodes: [], edges: []} } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expectComposer(page);
  const examples = page.getByRole("region", {name: "Example prompts"});
  await expect(examples.getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("button", {name: "Choose model, currently Auto"})).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", {name: "Study packs"})).toBeHidden();
  await expect(page.getByText("Link a project folder")).toBeHidden();
  const prompt = page.getByLabel("Study prompt");
  await prompt.fill("Protect this thought");
  await examples.getByText("Learn calculus from first principles").click();
  await expect(prompt).toHaveValue(/calculus/);
  await expect(prompt).toBeFocused();
  await expect(page.getByLabel(/Study mode:.*plan/)).toBeVisible();
  await expect(page.getByRole("button", {name: /Unsaved draft.*Protect this thought/})).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByText("Try an offline exercise").click();
  await expect(page.getByRole("dialog")).toContainText("Will the lookup find B?");
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveValue(/calculus/);
  await page.reload();
  await expectComposer(page);
});

test("focus topics and project linking stay available outside the launch content", async ({ page, request }) => {
  await request.post("/api/profile", {data: {profile: {onboardingCompleted: true, focusTopics: ["Ocean currents"], defaultMode: "quiz"}}});
  await page.goto("/");
  await expectComposer(page);
  const sidebar = page.locator("aside");
  await sidebar.getByText("Focus topics").click();
  await sidebar.getByRole("button", {name: "Ocean currents"}).click();
  await expect(page.getByLabel("Study prompt")).toHaveValue("Ocean currents");
  await expect(page.getByLabel(/Study mode:.*quiz/)).toBeVisible();
  await page.getByRole("button", {name:"Attachments and projects"}).click();
  await page.getByRole("menuitem", {name: "Link a project folder"}).click();
  await expect(page.getByRole("dialog", {name:"Add project"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Study prompt")).toHaveValue("Ocean currents");
});

test("a fresh profile gets a one-time welcome that can be replayed from search", async ({page,request}) => {
  await page.route("**/api/profile", route => route.fulfill({ json: { profile: null } }), { times: 1 });
  await page.goto("/");
  const welcome = page.getByRole("dialog", { name: "Welcome to Mellon" });
  await expect(welcome).toBeVisible();
  const saved = page.waitForResponse(r => r.url().endsWith("/api/profile") && r.request().method() === "POST");
  await page.keyboard.press("Escape");
  expect((await saved).ok()).toBeTruthy();
  expect((await (await request.get("/api/profile")).json()).profile.onboardingCompleted).toBe(true);
  await page.reload();
  await expect(page.getByRole("status", { name: "App analytics notice" })).toBeVisible();
  await expectComposer(page);
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("walkthrough");
  await page.getByText("Replay Mellon walkthrough").click();
  await expect(welcome).toBeVisible();
  await welcome.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByLabel("Study prompt")).toBeFocused();
});

test("offline practice from the welcome needs no agent and leaves analytics off", async ({ page, request }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await page.route("**/api/acp/status*", route => route.fulfill({ json: { agents: [] } }));
  const sent: string[] = [];
  page.on("request", r => {
    if (r.method() === "POST" && /\/api\/(telemetry|acp\/stream)$/.test(r.url())) sent.push(r.url());
  });
  await page.goto("/");
  const welcome = page.getByRole("dialog", { name: "Welcome to Mellon" });
  await welcome.getByRole("button", { name: /Try an offline exercise/ }).click();
  await expect(page.getByRole("heading", { name: "Will the lookup find B?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectComposer(page);
  await expect.poll(async () => (await (await request.get("/api/profile")).json()).profile.onboardingCompleted).toBe(true);
  expect(sent).toEqual([]);
});

test("setup can open agent instructions and resume after a failed connection check", async ({ page, request }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await page.route("**/api/acp/status*", route => route.fulfill({ status: 503 }));
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "MacIntel" }));
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Set up Mellon/ }).click();
  await dialog.getByRole("button", { name: /\/plan/ }).click();
  await expect(dialog.getByText("⌘ ↵")).toBeVisible();
  await page.keyboard.press("Meta+Enter");
  await expect(dialog.getByRole("status")).toContainText("Couldn’t check this device");
  await dialog.getByRole("button", { name: "Agents", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Agents" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("heading", { name: "Pick your default agent" })).toBeVisible();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /\/plan/ })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Set up later" }).click();
  await expectComposer(page);
  await expect(page.getByLabel(/Study mode:.*explain/)).toBeVisible();
});

test("a handoff prompt bypasses the welcome", async ({ page, request }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await page.goto("/?prompt=Tree%20rotations");
  await expect(page.getByLabel("Study prompt")).toHaveValue("Tree rotations");
  await expect(page.getByRole("status", { name: "App analytics notice" })).toBeVisible();
  await expectComposer(page);
  expect((await (await request.get("/api/profile")).json()).profile.onboardingCompleted).toBe(false);
});

test("restored work takes precedence over an incomplete profile", async ({ page, request }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await request.post("/api/workspace", { data: { composerDraft: "My saved topic" } });
  await page.goto("/");
  await expect(page.getByLabel("Study prompt")).toHaveValue("My saved topic");
  await expect(page.getByRole("status", { name: "App analytics notice" })).toBeVisible();
  await expectComposer(page);
  await page.getByRole("button", { name: "Take a tour" }).click();
  await page.getByRole("button", { name: "Show me around" }).click();
  await expect(page.getByRole("dialog")).toContainText("Start with a question");
  await expect(page.getByRole("button", { name: /Use example/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Close tour" }).click();
  await expect(page.getByLabel("Study prompt")).toHaveValue("My saved topic");
});

test("first launch: composer, streaming replay turn, and track creation", async ({ page }) => {
  page.on("pageerror", (err) => {
    throw err;
  });

  await page.goto("/");
  await expectComposer(page);

  await expect(page.getByRole("heading", { name: "What do you want to learn?" })).toBeVisible();

  await sendPrompt(page, "Explain closures in JavaScript");

  // Streaming turn renders thinking/tool chips, answer markdown, and a completed track title.
  await expect(page.getByText("Replay Agent Response")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Received prompt:")).toBeVisible();
  const activity = page.locator("article details").filter({hasText:"Agent activity"});
  await expect(activity).toHaveCount(1);
  await activity.locator("summary").first().press("Enter");
  await expect(activity).toHaveAttribute("open","");
  await expect(page.getByText("Explain closures in JavaScript").first()).toBeVisible();

  // Agent turns are persisted into the sidebar list as a real track.
  await expect(page.getByRole("button", { name: /^Explain closures in JavaScript/ })).toBeVisible();

  // Wait for streaming to finish so the send button returns.
  await expect(page.getByRole("button", { name: "Send prompt" })).toBeVisible({
    timeout: 20_000,
  });
});

test("returning learner with completed onboarding skips the tour", async ({ page, request }) => {
  const save = await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: true, name: "Alex" } },
  });
  expect(save.ok()).toBeTruthy();

  await page.goto("/");
  await expect(page.getByText(/Learning as Alex/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Take a tour" })).toBeVisible();
});

test("slash mode: /quiz switches to active-recall response", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);

  await sendPrompt(page, "/quiz atomic rename durability");

  await expect(page.getByText("Quick Active-Recall Check")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("torn write").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Send prompt" })).toBeVisible({
    timeout: 20_000,
  });
});

test("permission approval: agent tool request renders card and resolves", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);

  await sendPrompt(page, "Run the replay tool [permission]");

  const card = page.getByRole("heading", { name: "Replay tool permission" });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("execute", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Allow once" }).click();

  await expect(card).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText("Replay Agent Response")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Permission decision: allow_once")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send prompt" })).toBeVisible({
    timeout: 20_000,
  });
});

test("long track: virtualized feed measures items and scrolls clear of the prompt dock", async ({
  page,
  request,
}) => {
  const now = new Date().toISOString();
  const longAnswer = [
    "We'll build one mental model and test it as we go.",
    "",
    "```python",
    "def predict(x, w, b):",
    "    return w * x + b",
    "```",
    "",
    "Imagine you tune `w` and `b` until `loss` is essentially **0** on the last 10 years of stock prices. " +
      "Now think about what happens when you take that model to next week's prices. ".repeat(14),
    "",
    "**Question (one answer, be specific): what single number would you look at next to decide whether this model actually learned anything useful, rather than just memorizing the past?**",
    "",
    "Once you answer, we'll connect this to bias, variance, and why a model that perfectly fits history can still be useless tomorrow.",
  ].join("\n");

  const seed = await request.post("/api/workspace", {
    data: {
      sessions: [
        {
          id: "layout-track",
          title: "Layout regression track",
          agentId: "opencode",
          updatedAt: now,
        },
      ],
      turnsByTrack: {
        "layout-track": [
          {
            id: "layout-turn",
            role: "assistant",
            agentId: "opencode",
            model: "tokenrouter/deepseek/deepseek-v4.1-flash-1214-free",
            sessionMode: "default",
            learningMode: "explain",
            prompt: "/explain Start a Socratic session",
            answerMarkdown: longAnswer,
            createdAt: now,
            elapsedSeconds: 25,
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
      activeSessionId: "layout-track",
      drafts: [],
      draftsByTrack: {},
      composerDraft: "",
    },
  });
  expect(seed.ok()).toBeTruthy();

  await page.goto("/");
  await expectComposer(page);
  await expect(page.locator("article")).toHaveCount(1);

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const scroll = [...document.querySelectorAll("main div.overflow-y-auto")].find((el) =>
          el.querySelector("article"),
        );
        const article = scroll?.querySelector("article");
        const virtualizer = scroll?.firstElementChild?.firstElementChild;
        const dock = document.querySelector("[data-prompt-dock]");
        if (!scroll || !article || !virtualizer || !dock) return null;
        const articleHeights = [...document.querySelectorAll("article")].reduce(
          (sum, el) => sum + el.getBoundingClientRect().height,
          0,
        );
        const virtualHeight = virtualizer.getBoundingClientRect().height;
        const distanceFromBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
        const articleBottom = article.getBoundingClientRect().bottom;
        const dockTop = dock.getBoundingClientRect().top;
        return {
          measured: virtualHeight >= articleHeights - 1,
          nearBottom: distanceFromBottom < 96,
          clearOfDock: articleBottom <= dockTop,
          virtualHeight,
          articleHeights,
          distanceFromBottom,
          articleBottom,
          dockTop,
        };
      }),
    )
    .toMatchObject({ measured: true, nearBottom: true, clearOfDock: true });
});

test("typing and replay streaming remain responsive on a 100-turn track", async ({ page, request }, info) => {
  const trackId = "performance-track";
  const now = new Date().toISOString();
  const seeded = await request.post("/api/workspace", { data: {
    sessions: [{ id: trackId, title: "Performance track", agentId: "opencode", updatedAt: now }],
    activeSessionId: trackId,
    turnsByTrack: {
      [trackId]: Array.from({ length: 100 }, (_, i) => ({
        id: `perf-turn-${i}`,
        role: "assistant",
        agentId: "opencode",
        sessionMode: "default",
        learningMode: "explain",
        prompt: `Earlier study prompt ${i + 1}`,
        answerMarkdown: "### Study evidence\n\n**Recall.** ".repeat(8),
        createdAt: now,
        elapsedSeconds: 1,
        isStreaming: false,
        thinkingSteps: [],
        toolCalls: [],
        rawWireEvents: [],
        sources: [],
        followUps: [],
        contextChunks: [],
      })),
    },
  } });
  expect(seeded.ok()).toBeTruthy();

  await page.goto("/");
  await expectComposer(page);
  await expect(page.locator("article").first()).toBeVisible();
  const textarea = page.locator("textarea").first();
  const [timings] = await Promise.all([
    page.evaluate(() => new Promise<number[]>((resolve) => {
      const samples: number[] = [];
      let previous: number | undefined;
      const measure = (time: number) => {
        if (previous !== undefined) samples.push(time - previous);
        previous = time;
        if (samples.length === 90) resolve(samples);
        else requestAnimationFrame(measure);
      };
      requestAnimationFrame(measure);
    })),
    (async () => {
      await textarea.pressSequentially("Recall how closure scope is resolved", { delay: 14 });
      await textarea.press("Enter");
    })(),
  ]);
  await expect(page.getByText("Replay Agent Response")).toBeVisible({ timeout: 30_000 });
  const sorted = timings.toSorted((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  console.log("100-turn frame times (ms)", { median, p95 });
  await info.attach("frame-timings", {
    body: JSON.stringify({ medianMs: median, p95Ms: p95, samples: sorted.length }),
    contentType: "application/json",
  });
  expect(median).toBeLessThanOrEqual(20);
  expect(p95).toBeLessThanOrEqual(50);
});

test("the command palette starts a due recall review", async ({ page, request }) => {
  const seen = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const graph = await request.post("/api/knowledge-graph", { data: { graph: {
    version: 1,
    updatedAt: seen,
    nodes: [{
      id: "atomic-writes", label: "Atomic writes", summary: "Publish a complete replacement.",
      mastery: "introduced", trackIds: [], projectIds: [], updatedAt: seen,
      evidence: [],
    }],
    edges: [],
  } } });
  expect(graph.ok()).toBeTruthy();
  await page.goto("/");
  await expectComposer(page);
  await page.keyboard.press("Control+k");
  await page.getByText("Review due concepts (1)").click();
  await expect(page.getByText("Quick Active-Recall Check")).toBeVisible();
});

test("phone navigation leaves room for the composer and dismisses on selection", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expectComposer(page);
  const show = page.getByRole("button", { name: "Show sidebar" });
  const prompt = page.getByRole("textbox", { name: "Study prompt" });
  await expect(show).toBeVisible();
  expect((await prompt.boundingBox())?.width).toBeGreaterThan(280);
  await show.click();
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "New track", exact: true }).click();
  await expect(drawer).toBeHidden();
  await sendPrompt(page, "Study on a phone");
  await expect(page.getByText("Replay Agent Response")).toBeVisible();
  await show.click();
  await drawer.getByRole("button", { name: /^Study on a phone/ }).click();
  await expect(drawer).toBeHidden();
  await expect(prompt).toBeInViewport();
});

test("keyboard sidebar resize and command palette", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);
  const divider = page.getByRole("separator", { name: "Resize sidebar" });
  const width = Number(await divider.getAttribute("aria-valuenow"));
  await divider.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", String(width + 16));
  await divider.press("Enter");
  await expect(divider).toHaveAttribute("aria-valuenow", String(width));
  await page.getByRole("button", { name: "Toggle split-pane mnemonic reader" }).click();
  const readerDivider = page.getByRole("separator", { name: "Resize mnemonic reader" });
  await expect(readerDivider).toBeVisible();
  const readerWidth = Number(await readerDivider.getAttribute("aria-valuenow"));
  await readerDivider.press("ArrowRight");
  await expect(readerDivider).toHaveAttribute("aria-valuenow", String(readerWidth + 16));
  await page.reload();
  await expectComposer(page);
  await page.getByRole("button", { name: "Toggle split-pane mnemonic reader" }).click();
  await expect(page.getByRole("separator", { name: "Resize mnemonic reader" })).toHaveAttribute(
    "aria-valuenow",
    String(readerWidth + 16),
  );
  await page.getByRole("separator", { name: "Resize mnemonic reader" }).press("Enter");
  await expect(page.getByRole("separator", { name: "Resize mnemonic reader" })).toHaveAttribute(
    "aria-valuenow",
    String(readerWidth),
  );
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("replay adapters preserve a track across Claude Code and Codex handoffs", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);
  await sendPrompt(page, "Explain lexical scope");
  await expect(page.getByText("Replay Agent Response")).toBeVisible();
  const detailsButton = page.getByRole("button", { name: "Turn details" }).first();
  await expect(detailsButton).toBeVisible();
  await detailsButton.click();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  for (const [index, agent] of ["Claude Code", "Codex"].entries()) {
    await page.keyboard.press("Control+k");
    await page.getByText("Hand off track to another agent…").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: new RegExp(agent) }).first().click();
    await dialog.getByLabel("Handoff note (optional)").fill("Continue with scope examples");
    await dialog.getByRole("button", { name: "Hand off to " + agent }).click();
    await expect(page.getByRole("heading", { name: "Replay Agent Response" })).toHaveCount(index + 2);
  }
  await expect(page.getByText(/Claude Code → Codex/).first()).toBeVisible();
  await expect.poll(async () => {
    const { workspace } = await (await page.request.get("/api/workspace")).json();
    return workspace.turnsByTrack[workspace.activeSessionId]?.map(
      (turn: { agentId: string }) => turn.agentId,
    );
  }).toEqual(["opencode", "claude", "codex"]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Replay Agent Response" })).toHaveCount(3);
  await expect(page.getByText(/Continue with scope examples/).first()).toBeVisible();
});

test("tour is optional and restores the topic even if the last track was deleted", async ({ page, request }) => {
  expect((await request.post("/api/workspace", {
    data: { sessions: [], activeSessionId: "deleted-track", composerDraft: "" },
  })).ok()).toBeTruthy();
  await page.goto("/");
  await expectComposer(page);
  const topic = page.getByLabel("Study prompt");
  await topic.fill("Tree rotations");
  const tour = page.getByRole("button", { name: "Take a tour" });
  await tour.click();
  await page.getByRole("button", { name: /Set up Mellon/ }).click();
  await expect(page.getByRole("dialog").locator("button[aria-pressed]")).toHaveCount(6);
  await page.getByText("Set up later").click();
  await expect(topic).toHaveValue("Tree rotations");
  await expect.poll(async () => (await (await page.request.get("/api/workspace")).json()).workspace.composerDraft).toBe("Tree rotations");
  await page.reload();
  await expectComposer(page);
  await expect(topic).toHaveValue("Tree rotations");
  await tour.click();
  await expect(page.getByRole("dialog")).toContainText("Welcome to Mellon");
});

test("Configure runtimes opens settings for the model being browsed", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);
  const prompt = page.getByLabel("Study prompt");
  await prompt.fill("Keep my question");
  for (const [runtime, section] of [["Local", "Providers"], ["Codex", "Agents"]]) {
    await page.getByRole("button", { name: /Choose model, currently/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("aside").getByRole("button", { name: new RegExp(runtime) }).click();
    await dialog.getByRole("button", { name: /Configure runtimes/ }).click();
    await expect(dialog.getByRole("heading", { name: section, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(prompt).toHaveValue("Keep my question");
  }
});

test("Agents settings copies the Codex install command for the host", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/acp/status*", async (route) => {
    const response = await route.fetch();
    const data: { agents: { id: string; installed: boolean }[] } = await response.json();
    await route.fulfill({ response, json: {
      ...data,
      agents: data.agents.map((agent) => agent.id === "codex" ? { ...agent, installed: false } : agent),
    } });
  });
  await page.goto("/");
  await expectComposer(page);
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: /^Agents\b/ }).click();
  const command = process.platform === "linux"
    ? 'npm install --global --prefix "$HOME/.local" @agentclientprotocol/codex-acp'
    : "npm install --global @agentclientprotocol/codex-acp";
  const row = page.getByText(command, { exact: true }).locator("..");
  await row.getByRole("button", { name: "Copy install command" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(command);
});

test("failed sign-in keeps a topic through model selection and retry", async ({ page }) => {
  await page.route("**/api/acp/status*", async route => {
    const { cwd } = await (await route.fetch()).json();
    await route.fulfill({ json: {
      agents: [{ id: "opencode", installed: true }, { id: "codex", installed: true }],
      cwd,
    } });
  });
  await page.route("**/api/acp/models?*", route => {
    if (route.request().url().includes("agentId=opencode")) {
      return route.fulfill({ status: 401, json: { error: "Sign in required" } });
    }
    return route.fulfill({ json: { session: { sessionId: "test", configOptions: [{
      id: "model", category: "model", currentValue: "replay-deterministic-v1",
      options: [{ value: "replay-deterministic-v1", name: "Replay" }],
    }] } } });
  });
  await page.goto("/");
  await expectComposer(page);
  const topic = page.getByLabel("Study prompt");
  await topic.fill("Why does a compass point north?");
  await expect(page.getByText(/needs sign-in/)).toBeVisible();
  await topic.press("Enter");
  const picker = page.getByRole("dialog");
  await expect(picker).toContainText(/Sign in to OpenCode/i);
  await page.keyboard.press("Escape");
  await expect(topic).toHaveValue("Why does a compass point north?");
  await page.getByRole("button", { name: "Recheck connection" }).click();
  await expect(page.getByText(/needs sign-in/)).toBeVisible();
  await topic.press("Enter");
  await picker.getByRole("button", { name: /Codex/ }).click();
  await picker.getByRole("option", { name: /Replay.*Recommended/ }).click();
  await expect(topic).toHaveValue("Why does a compass point north?");
  await topic.press("Enter");
  await expect(page.getByText("Replay Agent Response")).toBeVisible();
});

test("a failed first request restores the editable prompt", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, "WebSocket", { value: undefined }); });
  await page.route("**/api/acp/stream", route => route.fulfill({
    status: 401, json: { error: "Please sign in again" },
  }));
  await page.goto("/");
  await expectComposer(page);
  await sendPrompt(page, "Why is the sky blue?");
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByLabel("Study prompt")).toHaveValue("Why is the sky blue?");
});

test("study actions and keyboard shortcuts keep the same topic", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);
  const topic = page.getByLabel("Study prompt");
  await topic.fill("Ocean tides");
  const modes = page.getByRole("button", { name: /Study mode:/ });
  await modes.click();
  for (const mode of ["explain", "plan", "code", "feynman", "quiz", "crucible"]) {
    await expect(page.locator("button[aria-pressed]").filter({ hasText: "/" + mode })).toBeVisible();
  }
  await page.getByRole("button", { name: /design a solution/i }).click();
  await expect(modes).toHaveAccessibleName(/crucible/);
  await page.keyboard.press("Alt+m");
  await expect(modes).toHaveAccessibleName(/explain/);
  await expect(topic).toHaveValue("Ocean tides");
});

test("the tour fits a narrow window and opens an editable example without sending it", async ({ request, page }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await page.setViewportSize({ width: 375, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Welcome to Mellon" })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await dialog.getByRole("button", { name: /Set up Mellon/ }).click();
  await expect(dialog.getByRole("heading", { name: "How do you want to study?" })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.getByRole("button", { name: "Show me around" }).click();
  await dialog.getByRole("button", { name: /Use example/ }).click();
  const prompt = page.getByLabel("Study prompt");
  await expect(prompt).toHaveValue("Why does binary search need a sorted list?");
  for (const target of ["prompt", "mode", "model", "sidebar", "tools"]) {
    await expect(page.locator("[data-tour-active]")).toHaveAttribute("data-tour", target);
    await expect(dialog).toBeInViewport({ ratio: 0.99 });
    if (target === "model") {
      await dialog.getByRole("button", { name: "Providers" }).click();
      await expect(page.getByText("Local Models", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toContainText("Choose your agent and model");
    }
    await dialog.getByRole("button", { name: target === "tools" ? "Finish" : "Next" }).click();
  }
  await expectComposer(page);
  await expect(prompt).toBeFocused();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.locator("[data-tour-active]")).toHaveCount(0);
});

test("the reminder time picker preserves arbitrary minutes and converts noon correctly", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("mellon:review-time")) {
      localStorage.setItem("mellon:review-time", "00:37");
    }
    Object.defineProperty(window, "Notification", {
      value: class {
        static permission = "granted";
        static async requestPermission() { return "granted"; }
      },
    });
  });
  await page.route("**/api/review/triage*", route => route.fulfill({
    json: { totalConcepts: 0, triage: { totalDue: 0, targets: [], frontier: [] } },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Tools & Info" }).click();
  const time = page.getByLabel("Daily reminder time");
  await expect(time).toHaveValue("12:37 AM");
  await time.fill("17:08");
  await time.press("Tab");
  await expect(time).toHaveValue("5:08 PM");
  await time.fill("12:42 pm");
  await time.press("Enter");
  await expect(time).toHaveValue("12:42 PM");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("mellon:review-time"))).toBe("12:42");
});

test("a daily browser reminder opens Micro-Drill once across reloads",async ({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem("mellon:review-time","00:00");
    Object.defineProperty(window,"Notification",{value:class {
      static permission="granted";
      onclick?:()=>void;
      constructor(title:string) {
        const calls=JSON.parse(localStorage.getItem("notice-test") || "[]");
        localStorage.setItem("notice-test",JSON.stringify([...calls,title]));
        setTimeout(()=>this.onclick?.(),50);
      }
      close(){}
    }});
  });
  await page.route("**/api/review/triage*",route=>route.fulfill({json:{totalConcepts:3,triage:{totalDue:3,targets:[],frontier:[]}}}));
  await page.goto("/");
  await expect(page.getByRole("dialog",{name:/60-Second Active Recall/})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await expectComposer(page);
  expect(await page.evaluate(()=>localStorage.getItem("notice-test"))).toEqual('["3 concepts due"]');
});

test("returning users can choose analytics only after disclosure in settings", async ({page})=>{
  const changes:boolean[]=[];
  await page.route("**/api/telemetry",route=>{
    const request=route.request();
    if(request.method()==="POST") changes.push(request.postDataJSON().enabled);
    return route.fulfill({json:{enabled:changes.at(-1) ?? false,disabled:false}});
  });
  await page.goto("/");
  const notice=page.getByRole("status", {name:"App analytics notice"});
  await expect(notice).toBeVisible();
  await notice.getByRole("button",{name:"Review",exact:true}).click();
  await expect(page.getByRole("checkbox",{name:"Share app analytics"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expectComposer(page);
  await page.getByRole("button",{name:"Open settings"}).click();
  await page.getByRole("button",{name:"Tools & Info"}).click();
  const toggle=page.getByRole("checkbox",{name:"Share app analytics"});
  await expect(toggle).toHaveAccessibleDescription(/installation ID.*PostHog/);
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  expect(changes).toEqual([]);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(changes).toEqual([true,false]);
});

test("number keys select a quiz answer and Enter submits only after confirmation", async ({page}) => {
  await page.goto("/");
  await expectComposer(page);
  await sendPrompt(page, "/quiz numbered-choice-fixture");
  const option = page.getByRole("button", {name:"Option 1", exact:true});
  await option.focus();
  await page.keyboard.press("2");
  await expect(page.getByRole("button", {name:"Option 2", exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText("I choose option 2.", {exact:true})).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByText("I choose option 2.", {exact:true}).first()).toBeVisible();
});

test("Capture keeps native popover shortcuts while typing", async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "mellonDesktop", {value:{isDesktop:true,platform:"linux"}});
    window.close = () => {document.body.dataset.closed = "yes";};
  });
  await page.goto("/micro-drill?tab=capture");
  const capture = page.getByLabel("Snippet to capture");
  await expect(capture).toBeFocused();
  await capture.press("3");
  await expect(capture).toHaveValue("3");
  await capture.press("Control+1");
  await expect(page.getByRole("tab", {name:/Drill/})).toHaveAttribute("aria-selected","true");
  await page.keyboard.press("Control+2");
  await expect(capture).toBeFocused();
  await capture.press("Escape");
  await expect(page.locator("body")).toHaveAttribute("data-closed","yes");
});

test("a busy reminder lock queues the next tab instead of skipping it", async ({page, context}) => {
  const other = await context.newPage();
  await other.goto("/micro-drill");
  await other.evaluate(async () => {
    await new Promise<void>(ready => {
      void navigator.locks.request("mellon-review", () => new Promise<void>(release => {
        window.addEventListener("release-lock", () => release(), {once:true});
        ready();
      }));
    });
    localStorage.setItem("mellon:review-time", "00:00");
  });
  await page.addInitScript(() => {
    Object.defineProperty(window,"Notification",{value:class {
      static permission="granted";
      constructor(title:string) { localStorage.setItem("reminder-message", title); }
    }});
  });
  await page.route("**/api/review/triage*", route => route.fulfill({json:{triage:{totalDue:2,targets:[],frontier:[]}}}));
  await page.goto("/");
  await expect.poll(() => other.evaluate(async () => (await navigator.locks.query()).pending?.some(lock => lock.name === "mellon-review"))).toBe(true);
  await other.evaluate(() => window.dispatchEvent(new Event("release-lock")));
  await expect.poll(() => page.evaluate(() => localStorage.getItem("reminder-message"))).toBe("2 concepts due");
});

test("first run saves study preferences and offers a workspace tour", async ({ page, request }) => {
  await request.post("/api/profile", { data: { profile: { onboardingCompleted: false } } });
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Set up Mellon/ }).click();
  await dialog.getByText("test what I remember", { exact: false }).click();
  await page.keyboard.press("Control+Enter");
  await dialog.getByRole("button", { name: /Codex/i }).click();
  await dialog.getByText("Continue").click();
  await dialog.getByText("Ocean", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ocean");
  await dialog.getByText("Continue").click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await dialog.getByText("Take tour").click();
  const prompt = page.getByLabel("Study prompt");
  await prompt.click();
  await prompt.fill("Explain closures");
  await expect(prompt).toBeFocused();
  await expect(dialog).toContainText("Start with a question");
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog).toContainText("Choose how to study");
  await dialog.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Choose model, currently/ }).click();
  const search = page.getByPlaceholder("Search models");
  await search.fill("sad");
  await expect(dialog).toContainText("No models match");
  await expect(search).toHaveCSS("outline-style", "none");
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toContainText("Choose your agent and model");
  await expect(prompt).toHaveValue("Explain closures");
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("button", { name: "New track" })).toHaveAttribute("data-tour-active", "");
  await dialog.getByRole("button", { name: "Next" }).click();
  await dialog.getByText("Finish").click();
  await page.reload();
  await expectComposer(page);
  await expect(page.getByLabel(/Study mode:.*quiz/)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ocean");
});

test("custom theme accepts typed hex and ignores invalid input", async ({ page }) => {
  await page.goto("/");
  await expectComposer(page);
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("button", { name: "Custom", exact: true }).first().click();
  const field = page.getByLabel("Accent hex");
  await field.fill("#abcdef");
  await expect(page.getByLabel("Accent color picker")).toHaveValue("#abcdef");
  await field.fill("invalid");
  await field.press("Tab");
  await expect(field).toHaveValue("#abcdef");
  await field.fill("123");
  await field.press("Enter");
  await expect(field).toHaveValue("#112233");
});
