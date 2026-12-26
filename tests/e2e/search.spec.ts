import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("warm cross-project search over 200 notes stays under 100ms at p95", async ({ request }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-search-"));
  try {
    const expected: string[] = [];
    for (const name of ["first", "second"]) {
      const project = path.join(root, name);
      const notes = path.join(project, ".mellon", "notes");
      fs.mkdirSync(notes, { recursive: true });
      for (let i = 0; i < 100; i++) {
        const file = path.join(notes, i + ".md");
        fs.writeFileSync(file, "# " + name + " topic" + i + "\n" + "Learning notes. ".repeat(100));
        if (i === 99) expected.push(fs.realpathSync(file));
      }
      const registered = await request.post("/api/projects/inspect", { data: { path: project } });
      expect(registered.ok()).toBeTruthy();
    }
    const search = async () => {
      const res = await request.get("/api/search?q=topic99");
      expect(res.ok()).toBeTruthy();
      const { results } = await res.json();
      expect(results.map((hit: { path: string }) => hit.path).sort()).toEqual(expected);
    };
    await search();
    const samples = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      await search();
      samples.push(performance.now() - start);
    }
    const p95 = samples.sort((a, b) => a - b)[18];
    console.log("Warm search p95", p95.toFixed(1), "ms");
    expect(p95).toBeLessThan(100);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Reader lists a local PDF even after the ordinary file limit", async ({ request }) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-reader-"));
  try {
    for (let i = 0; i < 205; i++) fs.writeFileSync(path.join(root, i + ".md"), "notes");
    fs.writeFileSync(path.join(root, "z-last.PDF"), "");
    expect((await request.post("/api/projects/inspect", {data:{path:root}})).ok()).toBeTruthy();
    const response = await request.post("/api/reader/load", {data:{kind:"list", projectPath:root}});
    expect(response.ok()).toBeTruthy();
    expect((await response.json()).files[0]).toBe("z-last.PDF");
  } finally {
    fs.rmSync(root, {recursive:true, force:true});
  }
});
