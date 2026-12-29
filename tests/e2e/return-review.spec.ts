import { expect, test } from "@playwright/test";

const old = new Date(Date.now() - 15 * 86400000).toISOString();

test("the continuation highlights the question and formats inline code", async ({ page, request }) => {
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: true } },
  })).ok()).toBeTruthy();
  const id = "token-generation";
  expect((await request.post("/api/workspace", { data: {
    sessions: [{ id, title: "Token generation", updatedAt: old, agentId: "opencode" }],
    activeSessionId: id,
    turnsByTrack: { [id]: [{
      id: "token-question", role: "assistant", agentId: "opencode",
      sessionMode: "default", learningMode: "explain", prompt: "Explain generation",
      answerMarkdown: 'Question: Why must the model choose `"on"` before continuing?',
      createdAt: old, elapsedSeconds: 1, isStreaming: false,
      thinkingSteps: [], toolCalls: [], rawWireEvents: [], sources: [],
      followUps: [], contextChunks: [],
    }] },
  } })).ok()).toBeTruthy();
  await page.goto("/");
  const card = page.getByRole("region", { name: "Continue studying" });
  const button = card.getByRole("button", { name: /Answer question.*Token generation/ });
  await expect(button).toContainText('Why must the model choose "on" before continuing?');
  await expect(button).not.toContainText("Question:");
  await expect(button.locator("code")).toHaveText('"on"');
  const idleBackground = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  await button.hover();
  await expect(button).not.toHaveCSS("background-color", idleBackground);
});

test("return to the open question without losing either draft", async ({page, request}) => {
  const sessions = ["Archived", "Snoozed", "Causality", "Complete"].map((title, i) => ({
    title, id: "return-" + i, updatedAt: old, agentId: "opencode", archived: i === 0,
    snoozedUntil: i === 1 ? new Date(Date.now() + 86400000).toISOString() : undefined,
  }));
  const turnsByTrack = Object.fromEntries(sessions.map(({id}, i) => [id, [{
    id: "turn-" + i, role: "assistant", agentId: "opencode", model: "replay",
    sessionMode: "default", learningMode: "quiz", prompt: "Study " + id,
    answerMarkdown: i === 3 ? "All done." : "What changes after an intervention?",
    createdAt: new Date(Date.now() - (i + 1) * 60000).toISOString(),
    elapsedSeconds: 1, isStreaming: false, thinkingSteps: [], toolCalls: [],
    rawWireEvents: [], sources: [], followUps: [], contextChunks: [],
  }]]));
  expect((await request.post("/api/workspace", {data: {
    sessions, turnsByTrack, activeSessionId: "", drafts: [], composerDraft: "",
    draftsByTrack: {"return-2": "Intervene on the cause"},
  }})).ok()).toBeTruthy();
  await page.goto("/");
  const card = page.getByRole("region", {name:"Continue studying"});
  await expect(card).toContainText("Causality");
  await expect(card).not.toContainText("What changes after an intervention?");
  await page.setViewportSize({width:390,height:800});
  await page.keyboard.press("Alt+t");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.setViewportSize({width:1280,height:800});
  const prompt = page.getByLabel("Study prompt");
  await prompt.fill("Another idea");
  await card.getByRole("button", {name:/Continue studying.*Causality/}).click();
  await expect(prompt).toHaveValue("Intervene on the cause");
  await expect(page.getByRole("article")).toContainText("What changes after an intervention?");
  await expect(page.getByRole("button", {name:/Unsaved draft.*Another idea/})).toBeVisible();
  await page.getByRole("button", {name:"Filter tracks"}).click();
  await page.getByRole("button", {name:"Unfinished"}).click();
  await expect(page.locator("aside [data-index]")).toHaveCount(1);
  await page.getByRole("button", {name:"Recent"}).click();
  await expect(page.locator("aside [data-index]")).toHaveCount(2);
  await page.getByRole("textbox", {name:"Filter tracks"}).fill("intervention");
  await expect(page.locator("aside [data-index]")).toHaveCount(1);
  await page.getByRole("textbox", {name:"Filter tracks"}).press("Escape");
  await page.getByRole("button", {name:"New track", exact:true}).click();
  await card.getByRole("button", {name:"Dismiss continuation"}).click();
  await page.reload();
  await expect(prompt).toBeEditable();
  await expect(card).toBeHidden();
  expect(page.url()).not.toContain("intervention");
});

test("scoped review pauses across reload and grades update the workspace, queue and drill", async ({page,request}) => {
  const project = {id:"review-a", name:"Review A", path:"/review-a", files:[], skillNames:[]};
  await page.addInitScript(active => {
    localStorage.setItem("mellon-projects:v1", JSON.stringify([active]));
    localStorage.setItem("mellon-active-project:v1", active.id);
  }, project);
  await page.route("**/api/projects/inspect", route => route.fulfill({json:{project}}));
  const nodes = ["Algebra","Geometry","Out of scope"].map((label,i) => ({
    id:"scoped-"+i, label, summary:"Summary", updatedAt:old, mastery:"practiced",
    trackIds:[], projectIds:[i === 2 ? "review-b" : project.id], evidence:[],
  }));
  await request.post("/api/workspace", {data:{sessions:[],activeSessionId:"",drafts:[],draftsByTrack:{},composerDraft:""}});
  expect((await request.post("/api/knowledge-graph",{data:{graph:{version:1, updatedAt:old, nodes,edges:[]}}})).ok()).toBeTruthy();
  await page.goto("/");
  const banner = page.getByRole("region",{name:"Due recall review"});
  await expect(banner).toContainText("2 due, 2 questions");
  await expect(page.getByRole("button", {name: /^Study tools$/i})).toBeVisible();
  await banner.getByRole("button").click();
  const dialog = page.getByRole("dialog");
  const attempt = page.getByLabel("Recall attempt from memory");
  await attempt.fill("My first attempt");
  await dialog.getByRole("button",{name:"Pause"}).click();
  await page.reload();
  await page.getByRole("button",{name:"Resume review"}).click();
  await expect(attempt).toHaveValue("My first attempt");
  await dialog.getByRole("button",{name:"Reveal invariant"}).click();
  await dialog.getByRole("button",{name:/Easy/}).click();
  await expect(dialog).toContainText("1 due");
  await expect(attempt).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(banner).toContainText("1 due, 1 question");
  await page.getByRole("button",{name:/Open knowledge graph/i}).click();
  await dialog.getByRole("button",{name:"Study queue"}).click();
  await expect(dialog).toContainText("1 due, 1 question");
  await expect(dialog).not.toContainText("Out of scope");
  await dialog.getByRole("button",{name:/Algebra/}).first().click();
  await expect(dialog).toContainText("Self-rated recall");
  await expect(dialog).toContainText("My first attempt");
  await dialog.getByRole("button",{name:/Geometry/}).first().click();
  await dialog.getByRole("button",{name:/Rate Geometry as Easy/}).last().click();
  await expect(dialog.getByText(/1 due, 1 question/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(banner).toBeHidden();
  await page.keyboard.press("Control+Shift+m");
  await expect(dialog).toContainText("All caught up");
  const other = await (await request.get("/api/review/triage?projectId=review-b")).json();
  expect(other.triage.totalDue).toBe(1);
  await request.post("/api/knowledge-graph",{data:{graph:{version:1,updatedAt:old,nodes:[],edges:[]},deletedNodeIds:nodes.map(n=>n.id)}});
});

test("implementation drills keep code editable and compare the sketch before rating", async ({ page }) => {
  const prompt = {
    question: "Implement verify_draft(ids) and write a Monte Carlo TVD test.",
    hint: "Start with one token.",
    expectedInvariant: "The output matches the target distribution.",
  };
  await page.route("**/api/review/triage*", route => route.fulfill({ json: {
    totalConcepts: 1,
    triage: { totalDue: 1, targets: [{ conceptId: "verify", label: "Parity", prompt }] },
  } }));
  await page.setViewportSize({ width: 580, height: 460 });
  await page.goto("/micro-drill");
  const editor = page.getByLabel("Recall attempt from memory");
  await expect(page.getByRole("button", { name: "Code", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Open in \/code/ })).toBeVisible();
  await expect(page.getByText(prompt.hint)).toBeHidden();
  await page.getByRole("button", { name: "Hint" }).click();
  await expect(page.getByText(prompt.hint)).toBeVisible();
  await editor.fill("def verify_draft(ids):");
  await editor.press("Enter");
  await editor.press("Tab");
  await editor.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("def verify_draft(ids):\n");
  await editor.press("Tab");
  await editor.pressSequentially("return 1");
  const sketch = "def verify_draft(ids):\n  return 1";
  await expect(editor).toHaveValue(sketch);
  await page.getByRole("button", { name: "Prose" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Prose" })).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toHaveValue(sketch);
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await editor.press("Control+Enter");
  await expect(page.locator("pre")).toHaveJSProperty("textContent", sketch);
  await expect(page.getByText(prompt.expectedInvariant)).toBeVisible();
  await page.keyboard.press("3");
  await expect(page.locator('[data-review-rating="3"]')).toBeFocused();
  await page.route("/", route => route.fulfill({ contentType: "text/html", body: "<main>Workspace</main>" }));
  await page.keyboard.press("Control+o");
  await expect(page.getByRole("main")).toHaveText("Workspace");
  expect(await page.evaluate(() => sessionStorage.getItem("mellon-prompt-handoff")))
    .toBe(`/code Parity: ${prompt.question}`);
});

test("prose drills reveal on Enter and keep Shift+Enter for a new line", async ({ page }) => {
  await page.route("**/api/review/triage*", route => route.fulfill({ json: {
    totalConcepts: 1,
    triage: { totalDue: 1, targets: [{
      conceptId: "recall", label: "Recall", prompt: { question: "Why practice recall?" },
    }] },
  } }));
  await page.goto("/micro-drill");
  const editor = page.getByLabel("Recall attempt from memory");
  await expect(page.getByRole("button", { name: /Deep quiz/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hint" })).toHaveCount(0);
  await editor.fill("Retrieval");
  await editor.press("Shift+Enter");
  await editor.pressSequentially("Transfer");
  await expect(editor).toHaveValue("Retrieval\nTransfer");
  await editor.press("Enter");
  await expect(page.locator("pre")).toHaveJSProperty("textContent", "Retrieval\nTransfer");
});
