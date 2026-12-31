import { expect, test } from "@playwright/test";
import { build } from "esbuild";

// Mount real components in an isolated page, with no workspace database or agent.
let bundle: string;
test.beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { TrackDestinationDialog } from "@/components/harness/TrackDestinationDialog";
        import { MnemonicReaderPane } from "@/components/harness/MnemonicReaderPane";
        import { MicroDrillSurface } from "@/components/harness/MicroDrillSurface";
        import Markdown from "@/components/beautiful-ui/MarkdownRenderer";
        const root = createRoot(document.body.appendChild(document.createElement("div")));
        const doc = {id:"doc", title:"Paper", sections:[{id:"s", heading:"One", content:"Example", anchor:"§1", isCode:true}]};
        window.renderFixture = (name) => {
          if (name === "destination") root.render(<TrackDestinationDialog open onOpenChange={()=>{}}
            recipient="Tutor" sessions={[{id:"t",title:"Track",agentId:"claude"}]} activeSessionId="t"
            defaultChoice={{kind:"new",title:"Lab"}} defaultNewTitle="Lab" onConfirm={()=>{}} />);
          if (name === "reader") root.render(<MnemonicReaderPane initialReading={{doc, sectionId:"s"}}
            activeTrackId="t" recipient="Tutor" onClose={()=>{}}
            onLaunchCheckpoint={(mode)=>{ document.body.dataset.mode=mode; return true; }} />);
          if (name === "capture") root.render(<MicroDrillSurface initialTab="capture" />);
          if (name === "links") root.render(<Markdown markdown="[Note](foo.md) [Path](src/foo.ts)" isStreaming={false} />);
        };
      `,
    },
    write: false, bundle: true, platform: "browser", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    loader: { ".css": "empty", ".woff2": "empty", ".woff": "empty", ".ttf": "empty" },
  });
  bundle = result.outputFiles[0].text;
});

test.beforeEach(async ({ page }) => {
  await page.route("http://fixture.test/**", route => {
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    return route.fulfill({ json: { captures: [{ id: "1", status: "inbox", text: "Example", sourceTitle: "Paper" }] } });
  });
  await page.goto("http://fixture.test/drill");
  await page.addStyleTag({ content: "[data-slot=dialog-content]{position:fixed;inset:10%;z-index:50}" });
  await page.addScriptTag({ content: bundle });
});

test("destination edits survive parent rerenders", async ({ page }) => {
  const render = () => page.evaluate("window.renderFixture('destination')");
  await render();
  const input = page.getByLabel("New track title");
  await input.fill("Custom");
  await page.getByText("Existing track").click();
  await render();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(input).toHaveValue("Custom");
  await expect(page.getByText("Existing track").locator("..")).toHaveAttribute("aria-pressed", "true");
});

test("checkpoint replacement requires confirmation and supports cancellation", async ({ page }) => {
  await page.evaluate("window.renderFixture('reader')");
  await page.getByText("Quiz checkpoint").click();
  await page.getByText("Crucible", { exact: true }).click();
  await page.getByText("Keep current").click();
  await expect(page.locator("body")).toHaveAttribute("data-mode", "quiz");
  await page.getByText("Crucible", { exact: true }).click();
  await page.getByText("Replace checkpoint", { exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-mode", "crucible");
});

test("capture navigation waits for promotion after queuing the prompt", async ({ page }) => {
  await page.evaluate("window.renderFixture('capture')");
  const patch = page.waitForRequest(r => r.method() === "PATCH");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/captures", async route => {
    await hold;
    await route.fulfill({ json: { ok: true } });
  });
  await page.getByText("Study", { exact: true }).click();
  expect((await patch).postDataJSON()).toEqual({ id: "1", status: "promoted" });
  expect(await page.evaluate(() => sessionStorage.getItem("mellon-prompt-handoff"))).toContain("Source: Paper");
  expect(page.url()).toBe("http://fixture.test/drill");
  release();
  await expect(page).toHaveURL("http://fixture.test/");
});

test("note and local path hints are keyboard accessible", async ({ page }) => {
  await page.evaluate("window.renderFixture('links')");
  for (const [label, hint] of [["Note", "foo.md"], ["Path", "src/foo.ts"]]) {
    const trigger = page.getByText(label, { exact: true });
    await expect(trigger).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await expect(page.locator("[data-slot=tooltip-content][data-open]")).toContainText(hint);
  }
});

test("rejected desktop handoff leaves the capture in Inbox", async ({ page }) => {
  const promotions: string[] = [];
  page.on("request", request => {
    if (request.method() === "PATCH") promotions.push(request.url());
  });
  await page.evaluate(() => {
    Object.assign(window, { mellonDesktop: { focusMainWindow: async () => false } });
  });
  await page.evaluate("window.renderFixture('capture')");
  const study = page.getByText("Study", { exact: true });
  await study.click();
  await expect(study).toBeEnabled();
  await expect(page.getByText("Example", { exact: true })).toBeVisible();
  expect(promotions).toEqual([]);
});
