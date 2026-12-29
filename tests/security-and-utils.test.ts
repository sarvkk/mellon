import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  resolveEnvApiKey,
  validateProviderBaseUrl,
  type HttpProviderConfig,
} from "@/lib/llm/providers";
import { buildStudySystemPrompt } from "@/lib/llm/providers/config";
import { stripLearningSlashCommand } from "@/lib/acp/turn-service";
import { learningModeSchema } from "@/lib/wire";
import { executeHttpTool } from "@/lib/llm/tools";
import { matchesCombo } from "@/lib/keybinds";
import { formatTrackAsMarkdown, slugifyFilename } from "@/lib/track-export";
import { readReleaseInfo } from "@/lib/changelog";
import {
  DEFAULT_LEARNER_PROFILE,
  compileLearnerSystemPrompt,
} from "@/lib/learner-profile";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  extractConceptsFromAnswer,
  mergeConceptsIntoGraph,
  getDueConcepts,
} from "@/lib/knowledge-graph";

test("resolveEnvApiKey only attaches env keys to official provider hosts", () => {
  const prevOpenRouter = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "sk-or-secret-test";
  try {
    const official: HttpProviderConfig = {
      preset: "openrouter",
      label: "OpenRouter",
      standard: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
    };
    assert.equal(resolveEnvApiKey(official), "sk-or-secret-test");

    const spoofed: HttpProviderConfig = {
      preset: "openrouter",
      label: "OpenRouter",
      standard: "openai-compatible",
      baseUrl: "https://evil.example/openrouter.ai/v1",
    };
    assert.equal(resolveEnvApiKey(spoofed), "");

    const explicit: HttpProviderConfig = {
      ...spoofed,
      apiKey: "user-explicit-key",
    };
    assert.equal(resolveEnvApiKey(explicit), "user-explicit-key");
  } finally {
    if (prevOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevOpenRouter;
  }
});

test("validateProviderBaseUrl restricts local provider to loopback and rejects non-http schemes", () => {
  assert.equal(validateProviderBaseUrl("local", "http://127.0.0.1:11434").ok, true);
  assert.equal(validateProviderBaseUrl("local", "http://localhost:8080/v1").ok, true);
  assert.equal(validateProviderBaseUrl("local", "http://169.254.169.254/latest").ok, false);
  assert.equal(validateProviderBaseUrl("api", "file:///etc/passwd").ok, false);
  assert.equal(validateProviderBaseUrl("api", "https://api.openai.com/v1").ok, true);
});

test("executeHttpTool blocks symlink escapes and preserves $ in edit replacements", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-tool-root-"));
  const outsideFile = path.join(os.tmpdir(), `mellon-outside-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, "top-secret", "utf8");
  const escapeLink = path.join(tmpRoot, "leak.txt");
  fs.symlinkSync(outsideFile, escapeLink);

  const sampleFile = path.join(tmpRoot, "sample.txt");
  fs.writeFileSync(sampleFile, "price = PLACEHOLDER\n", "utf8");

  try {
    const readEscape = await executeHttpTool("read", { path: "leak.txt" }, {
      cwd: tmpRoot,
      sessionMode: "default",
    });
    assert.equal(readEscape.isError, true);
    assert.match(readEscape.output, /Access denied/i);

    const editDollar = await executeHttpTool(
      "edit",
      { path: "sample.txt", old_text: "PLACEHOLDER", new_text: "$& + $$ + $1" },
      { cwd: tmpRoot, sessionMode: "default" },
    );
    assert.equal(editDollar.isError, undefined);
    assert.equal(fs.readFileSync(sampleFile, "utf8"), "price = $& + $$ + $1\n");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test("matchesCombo falls back to e.code for macOS Option+letter shortcuts", () => {
  const macOptionN = {
    key: "ñ",
    code: "KeyN",
    altKey: true,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
  } as KeyboardEvent;
  assert.equal(matchesCombo(macOptionN, "Alt+N"), true);
  assert.equal(matchesCombo(macOptionN, "Alt+M"), false);
});

test("track export formats markdown and slugifies filenames", () => {
  assert.equal(slugifyFilename("Attention & KV Cache (2026)!"), "attention-kv-cache-2026");
  const md = formatTrackAsMarkdown("Attention", [
    {
      id: "t1",
      role: "assistant",
      agentId: "opencode",
      model: "gpt-5",
      sessionMode: "plan",
      learningMode: "feynman",
      prompt: "Explain KV cache",
      createdAt: "2026-12-22T00:00:00Z",
      elapsedSeconds: 1.2,
      isStreaming: false,
      thinkingSteps: [],
      toolCalls: [],
      answerMarkdown: '<final_answer>It caches past K/V projections.</final_answer>\n<mellon-concepts>{"prompt":"Hidden recall?"}</mellon-concepts>',
      sources: [],
      followUps: [],
      contextChunks: [],
      rawWireEvents: [],
    },
  ]);
  assert.match(md, /# Attention/);
  assert.match(md, /Explain KV cache/);
  assert.match(md, /It caches past K\/V projections\./);
  assert.doesNotMatch(md, /final_answer|mellon-concepts|Hidden recall/);
});

test("readReleaseInfo reads package version and skips unversioned changelog headings", () => {
  const info = readReleaseInfo();
  assert.match(info.version, /^\d+\.\d+\.\d+/);
  assert.ok(Array.isArray(info.entries));
  assert.ok(info.entries.length >= 1);
  assert.equal(info.entries[0].version, info.version);
  assert.ok(info.entries.every((entry) => /^\d+\.\d+\.\d+/.test(entry.version)));
});

test("compileLearnerSystemPrompt builds structured prompt and honors custom override", () => {
  const generated = compileLearnerSystemPrompt({
    ...DEFAULT_LEARNER_PROFILE,
    name: "Sam",
    level: "research",
    focusTopics: ["Systems & Distributed", "Compilers"],
    frictionLevel: "strict",
    responseStyle: "thorough",
  });
  assert.match(generated, /Learner: Sam\./);
  assert.match(generated, /Systems & Distributed, Compilers/);
  assert.match(generated, /Strict/);

  const overridden = compileLearnerSystemPrompt({
    ...DEFAULT_LEARNER_PROFILE,
    customSystemPrompt: "Always quiz me in Socratic style.",
  });
  assert.equal(overridden, "Always quiz me in Socratic style.");
});

test("knowledge graph extracts hidden concept tags and enforces mastery promotion rules", () => {
  const raw =
    'KV caching avoids recomputing past keys and values.\n\n<mellon-concepts>{"concepts":[{"label":"KV Cache","summary":"Caches past K/V tensors","mastery":"mastered","outcome":"transferred","evidence":"Applied caching to incremental inference"}],"edges":[{"from":"Attention","to":"KV Cache","relation":"prerequisite"}]}</mellon-concepts>';
  const { cleanMarkdown, extracted } = extractConceptsFromAnswer(raw);
  assert.equal(cleanMarkdown, "KV caching avoids recomputing past keys and values.");
  assert.ok(extracted);
  assert.equal(extracted.concepts.length, 1);
  assert.equal(extracted.edges.length, 1);

  // /explain caps automatic mastery at "introduced" even if model suggests "mastered"
  const afterExplain = mergeConceptsIntoGraph(EMPTY_KNOWLEDGE_GRAPH, extracted, {
    trackId: "track-1",
    turnId: "turn-1",
    mode: "explain",
  });
  const kvNode1 = afterExplain.nodes.find((n) => n.id === "kv-cache");
  assert.equal(kvNode1?.mastery, "introduced");

  // /quiz can promote to "mastered"
  const afterQuiz = mergeConceptsIntoGraph(afterExplain, extracted, {
    trackId: "track-1",
    turnId: "turn-2",
    mode: "quiz",
  });
  const kvNode2 = afterQuiz.nodes.find((n) => n.id === "kv-cache");
  assert.equal(kvNode2?.mastery, "mastered");
  assert.equal(afterQuiz.edges.length, 1);
});

test("recall reviews become due on schedule and mastery requires transfer evidence", () => {
  const graph = mergeConceptsIntoGraph(EMPTY_KNOWLEDGE_GRAPH, {
    concepts: [{ label: "Working memory", mastery: "mastered" }], edges: [],
  }, { trackId: "track", turnId: "asked-only", mode: "quiz" });
  const node = graph.nodes[0];
  assert.equal(node.mastery, "introduced");
  const started = Date.parse(node.evidence[0].timestamp);
  assert.equal(getDueConcepts(graph, started + 60_000).length, 0);
  assert.deepEqual(getDueConcepts(graph, started + 24 * 60 * 60 * 1000).map(({ label }) => label), ["Working memory"]);
});

test("crucible mode is accepted by schema, stripped as a slash command, prompted, and reaches practiced mastery", () => {
  assert.equal(learningModeSchema.parse("crucible"), "crucible");
  assert.equal(stripLearningSlashCommand("/crucible Reinvent Raft"), "Reinvent Raft");
  assert.match(buildStudySystemPrompt("crucible"), /Crucible day-zero adversarial reinvention/);

  const graph = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    { concepts: [{ label: "Raft log commit", mastery: "mastered" }], edges: [] },
    { trackId: "track-c", turnId: "turn-c", mode: "crucible" },
  );
  assert.equal(graph.nodes[0]?.mastery, "practiced");
});
