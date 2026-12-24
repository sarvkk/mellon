import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
test("browser + project migration and explicit deletion", async ({ request, page }) => {
  expect((await request.post("/api/profile", {
    data: { profile: { onboardingCompleted: false } },
  })).ok()).toBeTruthy();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-legacy-"));
  try {
    fs.mkdirSync(path.join(tmp, ".mellon"));
    fs.writeFileSync(
      path.join(tmp, ".mellon", "tracks.json"),
      JSON.stringify({ sessions: [{ id: "project", title: "Project data", agentId: "opencode" }] }),
    );
    expect((await request.post("/api/projects/inspect", { data: { path: tmp } })).ok()).toBeTruthy();
    await page.addInitScript(() => {
      localStorage.setItem(
        "mellon:v1",
        JSON.stringify({
          sessions: [{ id: "browser", title: "Browser data", agentId: "opencode" }],
          activeSessionId: "browser",
        }),
      );
      localStorage.setItem("mellon-drafts:v1", JSON.stringify({ draftsByTrack: { browser: "unfinished" } }));
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Skip tour" }).click();
    const load = async () => (await (await request.get("/api/workspace")).json()).workspace;
    await expect.poll(async () => (await load()).sessions.length).toBe(2);
    expect((await load()).draftsByTrack).toEqual({ browser: "unfinished" });
    await expect(page.getByLabel("Study prompt")).toHaveValue("unfinished");
    await page.goto("about:blank");
    expect(
      (
        await request.post("/api/workspace", {
          data: { sessions: [], drafts: [], draftsByTrack: {}, composerDraft: "", activeSessionId: "" },
        })
      ).ok(),
    ).toBeTruthy();
    await page.goto("/");
    await expect(page.getByLabel("Study prompt")).toHaveValue("");
    await expect(page.getByText("No tracks yet")).toBeVisible();
    await page.getByRole("button", { name: "Open settings" }).click();
    expect((await load()).sessions).toEqual([]);
    expect((await load()).draftsByTrack).toEqual({});
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
