import { test, expect } from "@playwright/test";
import axe from "axe-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

test("workspace accessibility", async ({ page, request }) => {
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: false } },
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
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    const problems = await page.evaluate(async () => {
      const { violations } = await window.axe.run();
      return violations.map(({ id, nodes }) => [id, nodes.slice(0, 3).map((n) => n.html.slice(0, 150))]);
    });
    expect.soft(problems).toEqual([]);
  }
  await expect(page.getByLabel("Study prompt")).toBeEditable();
  await page.getByRole("button", { name: "Take a tour" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit();
  await page.getByRole("button", { name: "Back to studying" }).click();
  await page.getByRole("button", { name: "Try an offline exercise" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await audit();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Open settings" }).click();
  await expect(page.getByLabel("Active tutoring system prompt")).toBeVisible();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("button", { name: "Show sidebar" })).toBeVisible();
  await audit();
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect(page.getByRole("dialog", { name: "Workspace navigation" })).toBeVisible();
  await audit();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Alt+t");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await audit();
  const prompt = page.getByLabel("Study prompt");
  await prompt.fill("Explain closures");
  await prompt.press("Enter");
  await expect(page.getByText("Replay Agent Response")).toBeVisible();
  await audit();
  // Leave no unfinished journal entry for the next browser workspace to recover.
  await expect.poll(async () => {
    const { workspace } = await (await request.get("/api/workspace")).json();
    return workspace.turnsByTrack[workspace.activeSessionId]?.at(-1)?.streamEndSeq;
  }).toBeGreaterThan(0);
});
