import { expect, test } from "@playwright/test";
import { THEME_PRESETS } from "../../src/lib/theme-presets";

test.beforeEach(async ({ request, page }) => {
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: false } },
  })).ok()).toBeTruthy();
  const sessions = ["Inference engines", "Study graphs", "Study calculus"].map((title, index) => ({
    id: "study-" + index, title, agentId: "opencode", updatedAt: new Date().toISOString(),
  }));
  expect((await request.post("/api/workspace", {
    data: { sessions, activeSessionId: sessions[0].id, draftsByTrack: { "study-2": "integrals" } },
  })).ok()).toBeTruthy();
  await page.addInitScript(() => localStorage.setItem("mellon-sidebar-width:v1", "200"));
  await page.goto("/");
  await page.getByRole("button", { name: "Skip tour" }).click();
});

test("narrow sidebar filters, navigates, and persists pins", async ({ page, request }) => {
  const sidebar = page.locator("aside").first();
  await expect(sidebar).toHaveCSS("width", "200px");
  expect(await sidebar.locator("kbd").evaluateAll(keys =>
    keys.every(key => key.scrollWidth <= key.clientWidth && key.clientHeight < 24))).toBe(true);
  await page.keyboard.press("Control+Shift+f");
  const filter = page.getByRole("textbox", { name: "Filter tracks" });
  await expect(filter).toBeFocused();
  await filter.fill("integrals opencode");
  await expect(sidebar.locator("[data-index]")).toHaveCount(1);
  await filter.fill("study");
  await filter.press("ArrowDown");
  await filter.press("Enter");
  await expect(filter).toBeHidden();
  await expect(page.getByLabel("Study prompt")).toHaveValue("integrals");
  await sidebar.locator("[data-index]").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin track" }).click();
  await expect.poll(async () => {
    const { workspace } = await (await request.get("/api/workspace")).json();
    return workspace.sessions.find((track: {id: string}) => track.id === "study-2")?.pinned;
  }).toBe(true);
  await page.reload();
  await expect(sidebar.locator("[data-index='0']")).toContainText("Study calculus");
  await sidebar.locator("[data-index='0']").hover();
  await sidebar.getByRole("button", { name: "Unpin Study calculus" }).click();
  await expect.poll(async () => {
    const { workspace } = await (await request.get("/api/workspace")).json();
    return workspace.sessions.find((track: {id: string}) => track.id === "study-2")?.pinned;
  }).toBe(false);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(sidebar.locator('[aria-current="page"]')).toContainText("Inference engines");
  await sidebar.getByRole("button", { name: "Filter tracks" }).click();
  await filter.fill("not present");
  await expect(sidebar.getByText("No tracks match this filter")).toBeVisible();
  await filter.press("Escape");
  await expect(sidebar.locator("[data-index]")).toHaveCount(3);
});

test("appearance presets follow system mode and control workspace surfaces", async ({ page }) => {
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Appearance" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "System", exact: true }).click();
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const preset of THEME_PRESETS) {
      await dialog.getByRole("button", { name: preset.label, exact: true }).click();
      const palette = preset[colorScheme];
      await expect.poll(() => page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        return ["--bg", "--surface", "--sidebar", "--brand", "--line-base", "--fg-muted", "--message-bg"].map(key => css.getPropertyValue(key).trim());
      })).toEqual([palette.canvas, palette.surface, palette.sidebar, palette.brand, palette.line, palette.muted, palette.message]);
    }
  }
  const border = () => dialog.evaluate(el => getComputedStyle(el).borderTopColor);
  const before = await border();
  await dialog.getByRole("slider", { name: "Border contrast" }).press("End");
  await expect.poll(border).not.toBe(before);
  const overlay = () => page.locator('[data-slot="dialog-overlay"]').evaluate(el => getComputedStyle(el).backgroundColor);
  const original = await overlay();
  await dialog.getByRole("slider", { name: "Overlay opacity" }).press("Home");
  await expect.poll(overlay).not.toBe(original);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "iris");
});

test("switching to an existing custom reading font loads its stylesheet once", async ({ page }) => {
  const link = page.locator("link#mellon-custom-fonts-css");
  await expect(link).toHaveCount(0);
  await page.route("**/api/fonts/css", route => route.fulfill({
    contentType: "text/css",
    body: '@font-face { font-family: "Saved Font"; src: local("Arial"); }',
  }));
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Appearance" }).click();
  const custom = page.getByRole("dialog").locator("button[aria-pressed]").filter({hasText: /^Custom$/});
  await custom.click();
  await expect.poll(() => page.evaluate(() => Array.from(document.fonts, font => font.family)))
    .toContain("Saved Font");
  await page.getByRole("button", {name: "Georgia", exact: true}).click();
  await custom.click();
  await expect(link).toHaveCount(1);
});

test("a saved project ignores a warm session from the server directory", async ({page}) => {
  await page.addInitScript(() => {
    const project = {id: "saved", path: "/saved", name: "Saved", files: [], skillNames: []};
    localStorage.setItem("mellon-projects:v1", JSON.stringify([project]));
    localStorage.setItem("mellon-active-project:v1", project.id);
  });
  await page.route("**/api/acp/status", route => route.fulfill({json: {
    agents: [{id: "opencode", installed: true, command: "opencode"}],
    cwd: "/server",
    warmSessions: {opencode: {sessionId: "wrong", configOptions: []}},
  }}));
  await page.route("**/api/acp/models?*", route => route.fulfill({json: {
    session: {sessionId: "right", configOptions: []},
  }}));
  const probe = page.waitForRequest(request => request.url().includes("/api/acp/models?"));
  await page.reload();
  const params = new URL((await probe).url()).searchParams;
  expect(params.get("agentId")).toBe("opencode");
  expect(params.get("cwd")).toBe("/saved");
});

test("Updates shows the bundled notes for the installed version", async ({page, request}) => {
  const response = await request.get("/api/release");
  expect(response.ok()).toBeTruthy();
  const {version, entries} = await response.json();
  expect(entries[0].version).toBe(version);
  await page.getByRole("button", {name: "Open settings"}).click();
  await page.getByRole("button", {name: "Updates", exact: true}).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(`v${version}`, {exact: true})).toBeVisible();
  await expect(dialog.getByText(entries[0].sections[0].items[0], {exact: true})).toBeVisible();
});
