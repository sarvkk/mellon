import test from "node:test";
import assert from "node:assert/strict";

import {
  analyzeAiExportHistory,
  htmlToReadableMarkdown,
  isBlockedReaderHost,
  normalizeReadableUrl,
  splitDocumentIntoSections,
} from "@/lib/mnemonic-reader";

test("normalizeReadableUrl upgrades arXiv /abs/ and /pdf/ links to HTML with /abs/ fallback", () => {
  const abs = normalizeReadableUrl("https://arxiv.org/abs/2205.14135");
  assert.equal(abs.isArxiv, true);
  assert.equal(abs.fetchUrl, "https://arxiv.org/html/2205.14135");
  assert.equal(abs.fallbackUrl, "https://arxiv.org/abs/2205.14135");

  const pdf = normalizeReadableUrl("https://arxiv.org/pdf/2307.08691v2.pdf");
  assert.equal(pdf.fetchUrl, "https://arxiv.org/html/2307.08691v2");

  const blog = normalizeReadableUrl("https://example.com/post");
  assert.equal(blog.isArxiv, false);
  assert.equal(blog.fetchUrl, "https://example.com/post");
});

test("htmlToReadableMarkdown and splitDocumentIntoSections anchor prose and code cleanly", () => {
  const { title, markdown } = htmlToReadableMarkdown(
    "<html><head><title>FlashAttention</title><style>body{}</style></head><body><article><h1>Tiling</h1><p>Keep SRAM small.</p><h2>Online Softmax</h2><p>Rescale running max.</p></article></body></html>",
  );
  assert.equal(title, "FlashAttention");
  const sections = splitDocumentIntoSections(markdown, { sourceLabel: title });
  assert.equal(sections.length, 2);
  assert.equal(sections[0].anchor, "§1");
  assert.equal(sections[0].heading, "Tiling");
  assert.equal(sections[1].heading, "Online Softmax");

  const code = Array.from({ length: 110 }, (_, i) => `const line${i} = ${i};`).join("\n");
  const codeSections = splitDocumentIntoSections(code, { sourceLabel: "src/app.ts", language: "ts" });
  assert.ok(codeSections.length >= 2);
  assert.match(codeSections[0].anchor, /^src\/app\.ts:L1-L/);
  assert.equal(codeSections[0].isCode, true);
});

test("analyzeAiExportHistory detects recurring topics across ChatGPT and Claude exports", () => {
  const claudeExport = JSON.stringify([
    {
      name: "Kubernetes ingress debugging",
      chat_messages: [
        { sender: "human", text: "Why does Kubernetes ingress return 502 with readiness probes?" },
      ],
    },
    {
      name: "More Kubernetes questions",
      chat_messages: [
        { sender: "human", text: "Explain Kubernetes ingress controller TLS termination again" },
      ],
    },
    {
      name: "Third Kubernetes thread",
      chat_messages: [
        { sender: "human", text: "How do Kubernetes readiness probes differ from liveness probes?" },
      ],
    },
  ]);

  const report = analyzeAiExportHistory(claudeExport);
  assert.equal(report.sourceFormat, "claude");
  assert.equal(report.totalThreads, 3);
  const k8s = report.clusters.find((c) => c.topic.toLowerCase() === "kubernetes");
  assert.ok(k8s);
  assert.equal(k8s.threadCount, 3);
  assert.match(k8s.suggestedPrompt, /3 separate sessions/);

  // Colliding punctuation terms must yield unique cluster IDs.
  const colliding = JSON.stringify([
    { title: "t1", messages: [{ role: "user", content: "Compare node.js streams with node-js buffers and c++ templates" }] },
    { title: "t2", messages: [{ role: "user", content: "Debug node.js event loop and node-js worker threads plus c++ move semantics" }] },
  ]);
  const collidedReport = analyzeAiExportHistory(colliding);
  const ids = collidedReport.clusters.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("c-plus-plus"));
});

test("isBlockedReaderHost blocks full loopback/private/CGNAT/IPv4-mapped IPv6 ranges", () => {
  for (const host of [
    "localhost",
    "sub.localhost",
    "127.0.0.1",
    "127.0.0.2",
    "10.0.0.5",
    "172.16.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "169.254.169.254",
    "[::1]",
    "[::ffff:7f00:1]",
    "::ffff:127.0.0.1",
    "[::127.0.0.1]",
    "[::7f00:1]",
    "[64:ff9b::127.0.0.1]",
    "[2002:7f00:1::]",
    "[::ffff:0:127.0.0.1]",
    "[0:0:0:0:0:0:0:1]",
    "fe80::1",
    "fc00::1",
    "internal.local",
  ]) {
    assert.equal(isBlockedReaderHost(host), true, `expected ${host} to be blocked`);
  }
  for (const allowed of ["arxiv.org", "example.com", "1.1.1.1", "8.8.8.8"]) {
    assert.equal(isBlockedReaderHost(allowed), false, `expected ${allowed} to be allowed`);
  }
});
