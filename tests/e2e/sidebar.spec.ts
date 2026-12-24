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
        return ["--bg", "--surface", "--sidebar", "--brand"].map(key => css.getPropertyValue(key).trim());
      })).toEqual([palette.canvas, palette.surface, palette.sidebar, palette.brand]);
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
