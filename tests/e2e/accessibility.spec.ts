import { test, expect } from "@playwright/test";
import axe from "axe-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

test("workspace accessibility", async ({ page, request }) => {
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: true } },
  })).ok()).toBeTruthy();
  const reset = await request.post("/api/workspace", { data: { sessions: [] } });
  expect(reset.ok()).toBeTruthy();
  await page.goto("/");
  await page.addScriptTag({ content: axe.source });
  async function audit() {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          // A closed activity disclosure can suspend transitions in its hidden subtree.
          // Those animations only finish when the disclosure opens.
          .filter((a) => a.effect?.getTiming().iterations !== Infinity &&
            !(a.effect as KeyframeEffect | null)?.target?.closest("details:not([open]) > div"))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    const problems = await page.evaluate(async () => {
      const { violations } = await window.axe.run();
      return violations.map(({ id, nodes }) => [id, nodes.slice(0, 3).map((n) => n.html.slice(0, 150))]);
    });
    expect.soft(problems).toEqual([]);
  }
  const prompt = page.getByLabel("Study prompt");
  await expect(prompt).toBeEditable();
  await prompt.focus();
  await expect(prompt).toHaveCSS("outline-style", "none");
  await expect(page.locator(".composer-mode-anchor")).toHaveCSS("box-shadow", /3px/);
  await page.getByRole("button", { name: "Take a tour" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit();
  await page.getByRole("button", { name: /Set up Mellon/ }).click();
  await expect(page.getByRole("heading", { name: "How do you want to study?" })).toBeVisible();
  await audit();
  await page.getByRole("button", { name: "Set up later" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await audit();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  const settingsTrigger = page.getByRole("button", { name: "Open settings" });
  await settingsTrigger.click();
  await expect(page.getByLabel("Active tutoring system prompt")).toBeVisible();
  const nameInput = page.getByRole("textbox", { name: "Name (optional)" });
  await nameInput.focus();
  await expect(nameInput).toHaveCSS("outline-style", "none");
  await expect(nameInput).toHaveCSS("box-shadow", /2px/);
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(settingsTrigger).toBeFocused();
  await page.setViewportSize({ width: 390, height: 800 });
  const sidebarTrigger = page.getByRole("button", { name: "Show sidebar" });
  await expect(sidebarTrigger).toBeVisible();
  await audit();
  await sidebarTrigger.click();
  await expect(page.getByRole("dialog", { name: "Workspace navigation" })).toBeVisible();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(sidebarTrigger).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  const themes = ["mellon", "slate", "true-dark", "t3-chat", "grove", "ocean", "ember", "iris"];
  for (const theme of themes) {
    for (const dark of [false, true]) {
      await page.evaluate(({ id, isDark }) => {
        document.documentElement.dataset.theme = id;
        document.documentElement.classList.toggle("dark", isDark);
        document.querySelector<HTMLElement>("aside button")?.focus();
      }, { id: theme, isDark: dark });
      await page.keyboard.press("Tab");
      const focusRing = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          outlineStyle: style.outlineStyle,
          outlineWidth: parseFloat(style.outlineWidth),
          outlineColor: style.outlineColor,
        };
      });
      expect(focusRing, `focus ring in ${theme} (${dark ? "dark" : "light"})`).not.toBeNull();
      expect(focusRing!.outlineStyle, `outlineStyle in ${theme} (${dark ? "dark" : "light"})`).not.toBe("none");
      expect(focusRing!.outlineWidth, `outlineWidth in ${theme} (${dark ? "dark" : "light"})`).toBeGreaterThanOrEqual(2);
    }
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "mellon";
    document.documentElement.classList.remove("dark");
  });
  await page.keyboard.press("Alt+t");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await audit();
  await prompt.fill("Explain closures");
  await prompt.press("Enter");
  await expect(page.getByText("Replay Agent Response")).toBeVisible();
  await audit();
  const activity = page.locator("article details").filter({hasText:"Agent activity"});
  await activity.locator("summary").first().click();
  await expect(activity).toHaveAttribute("open", "");
  await audit();
  // Leave no unfinished journal entry for the next browser workspace to recover.
  await expect.poll(async () => {
    const { workspace } = await (await request.get("/api/workspace")).json();
    return workspace.turnsByTrack[workspace.activeSessionId]?.at(-1)?.streamEndSeq;
  }).toBeGreaterThan(0);
});
