import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openLocalDatabase } from "../src/lib/local-db";
import { patchWorkspace, readWorkspace, writeWorkspace } from "../src/lib/workspace-store";
import {
  analyzeAiExportHistory,
  htmlToReadableMarkdown,
  splitDocumentIntoSections,
} from "../src/lib/mnemonic-reader";
import { passedReaderCheckpoint } from "../src/lib/reader-checkpoint";
import { extractStudyNoteFilename, isLocalOrRelativeHref } from "../src/lib/note-link-bus";
import { extractLocalPdfToMarkdown } from "../src/lib/pdf-reader";

test("#56 preferences-only patchWorkspace does not invalidate draftRevision or revision", async () => {
  const db = await openLocalDatabase({ inMemory: true });
  try {
    const initial = writeWorkspace(db, {
      sessions: [{ id: "track-1", title: "RLHF", agentId: "agy", updatedAt: "2026-01-01" }],
      turnsByTrack: { "track-1": [] },
      draftsByTrack: { "track-1": "initial draft" },
      composerDraft: "initial draft",
    });
    const before = readWorkspace(db);
    assert.equal(before.revision, initial.revision);
    assert.equal(before.draftRevision, initial.revision);

    // Reader checkpoint verification writes a preferences-only patch.
    patchWorkspace(db, {
      preferences: {
        verifiedReaderSections: { "paste:qa": ["attempt:sec-1"] },
      },
    });

    const afterPref = readWorkspace(db);
    assert.equal(afterPref.revision, before.revision);
    assert.equal(afterPref.draftRevision, before.draftRevision);

    // Subsequent draft save with cached draftRevision must succeed without conflict.
    const draftSave = writeWorkspace(db, {
      draftsByTrack: { "track-1": "" },
      composerDraft: "",
      expectedRevision: before.draftRevision,
    });
    assert.ok(draftSave.revision);
  } finally {
    db.close();
  }
});

test("#50 study-note and local-link classifiers intercept note links without breaking web URLs", () => {
  assert.equal(extractStudyNoteFilename(".mellon/notes/qa-test-rlhf-stages.md"), "qa-test-rlhf-stages.md");
  assert.equal(extractStudyNoteFilename("file:///Users/me/.mellon/notes/qa-test-rlhf-stages.md"), "qa-test-rlhf-stages.md");
  assert.equal(extractStudyNoteFilename("qa-test-rlhf-stages.md"), "qa-test-rlhf-stages.md");
  assert.equal(extractStudyNoteFilename("https://arxiv.org/abs/2203.02155"), null);
  assert.equal(extractStudyNoteFilename("../secret.md"), null);

  assert.equal(isLocalOrRelativeHref(".mellon/notes/foo.md"), true);
  assert.equal(isLocalOrRelativeHref("file:///tmp/test.txt"), true);
  assert.equal(isLocalOrRelativeHref("https://arxiv.org/abs/2203.02155"), false);
  assert.equal(isLocalOrRelativeHref("#section-1"), false);
});

test("#53 AI History Audit extracts multi-word phrases and filters generic words", () => {
  const fixture = JSON.stringify([
    {
      title: "QA thread one",
      messages: [
        { role: "user", content: "How does reward hacking happen?" },
        { role: "user", content: "Explain reward hacking with an example." },
      ],
    },
    {
      title: "QA thread two",
      messages: [
        { role: "user", content: "Why does reward hacking happen?" },
        { role: "user", content: "How can reward hacking be prevented?" },
      ],
    },
  ]);

  const report = analyzeAiExportHistory(fixture);
  const topics = report.clusters.map((c) => c.topic);
  assert.deepEqual(topics, ["Reward hacking"]);
  assert.equal(report.clusters[0]?.isPhrase, true);
  assert.equal(report.clusters[0]?.threadCount, 2);
});

test("#57/#58/#60/#63 arXiv LaTeXML parsing cleans front matter, math, and figures", () => {
  const arxivHtml = `
    <html>
      <head><title>Training language models to follow instructionswith human feedback</title></head>
      <body>
        <article class="ltx_document">
          <h1 class="ltx_title ltx_title_document">Training language models to follow instructions<br/>with human feedback</h1>
          <div class="ltx_authors">
            <span class="ltx_creator ltx_role_author">
              <span class="ltx_personname">Long Ouyang<span class="ltx_note ltx_role_thanks">**thanks: Equal contribution.</span></span>
            </span>
            <span class="ltx_creator ltx_role_author">
              <span class="ltx_personname">Jeff Wu<sup>footnotemark</sup></span>
            </span>
          </div>
          <div class="ltx_abstract">
            <h6 class="ltx_title ltx_title_abstract">Abstract</h6>
            <p>We scale attention by <math><semantics><mrow><msub><mi>d</mi><mi>k</mi></msub></mrow><annotation encoding="application/x-tex">d_k</annotation></semantics></math>.</p>
            <figure id="S0.F1">
              <object data="x1.svg" type="image/svg+xml"></object>
              <figcaption>Figure 1: Human evaluations of model outputs.</figcaption>
            </figure>
            <figure id="S0.F2">
              <img src="plots/fig2.png" alt="Scaling curve" />
              <figcaption>Figure 2: Scaling curve.</figcaption>
            </figure>
          </div>
        </article>
      </body>
    </html>
  `;

  const parsed = htmlToReadableMarkdown(arxivHtml, {
    baseUrl: "https://arxiv.org/html/2203.02155",
  });

  // #57: Visible title preserves space across <br/>
  assert.equal(parsed.title, "Training language models to follow instructions with human feedback");

  // #57 & #63: Authors & cleaned notes live in metadata, not checkpoint sections
  assert.deepEqual(parsed.metadata?.authors, ["Long Ouyang", "Jeff Wu"]);
  assert.deepEqual(parsed.metadata?.notes, ["Equal contribution."]);
  assert.ok(!parsed.markdown.includes("**thanks:"));
  assert.ok(!parsed.markdown.includes("footnotemark"));

  const sections = splitDocumentIntoSections(parsed.markdown, { sourceLabel: parsed.title });
  assert.equal(sections[0]?.heading, "Abstract");

  // #60: Math is emitted once as clean TeX, not duplicated "dkd_k"
  assert.ok(parsed.markdown.includes("$d_k$"));
  assert.ok(!parsed.markdown.includes("dkd_k"));

  // #58: <object> SVG figure emits safe source link + caption; raster <img> emits inline image
  assert.ok(parsed.markdown.includes("[Open Figure 1 in source](https://arxiv.org/html/2203.02155#S0.F1)"));
  assert.ok(parsed.markdown.includes("Figure 1: Human evaluations of model outputs."));
  assert.ok(parsed.markdown.includes("![Scaling curve](https://arxiv.org/html/plots/fig2.png)"));
});

test("#59 Crucible reader checkpoint rejects rubber-stamped v0 survival without adversarial trace", () => {
  const concepts = `<mellon-concepts>${JSON.stringify({
    concepts: [{ label: "RLHF", outcome: "recalled", evidence: "[§4] Proposed SFT + RM + PPO." }],
  })}</mellon-concepts>`;

  const rubberStamp = `Your v0 passed every invariant in the survival spec on the first try. ${concepts}`;
  assert.equal(passedReaderCheckpoint(rubberStamp, "§4", { mode: "crucible" }), false);

  const noTrace = `Nice design summary! That covers the main components. ${concepts}`;
  assert.equal(passedReaderCheckpoint(noTrace, "§4", { mode: "crucible" }), false);

  const softKeyword = `An edge case could matter. Your design looks safe. ${concepts}`;
  assert.equal(passedReaderCheckpoint(softKeyword, "§4", { mode: "crucible" }), false);

  const withTrace = `Kill trace: under a length-biased prompt distribution, the reward proxy can be exploited even with a KL penalty. After tightening the invariant, your v1 survived the counterexample. ${concepts}`;
  assert.equal(passedReaderCheckpoint(withTrace, "§4", { mode: "crucible" }), true);
});

test("#60 TeX angle brackets survive HTML tag stripping intact", () => {
  const html = `<article><p>Condition: <math><semantics><mrow><mi>a</mi><mo>&lt;</mo><mi>b</mi><mo>&gt;</mo><mi>c</mi></mrow><annotation encoding="application/x-tex">a &lt; b &gt; c</annotation></semantics></math></p></article>`;
  const parsed = htmlToReadableMarkdown(html);
  assert.ok(parsed.markdown.includes("$a < b > c$"), `got: ${parsed.markdown}`);
});

test("#62 bundled PDF extractor reads selectable text on Node 20 without external binaries", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-pdf-"));
  const pdfPath = path.join(dir, "sample.pdf");
  const minimalPdf = Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 12 Tf 10 100 Td (Hello Mellon PDF) Tj ET\nendstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \n0000000222 00000 n \n0000000315 00000 n \ntrailer<</Size 6/Root 1 0 R>>\nstartxref\n383\n%%EOF",
  );
  fs.writeFileSync(pdfPath, minimalPdf);
  try {
    const res = await extractLocalPdfToMarkdown(pdfPath);
    assert.equal(res.extractor, "bundled");
    assert.equal(res.pageCount, 1);
    assert.ok(res.markdown.includes("Hello Mellon PDF"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
