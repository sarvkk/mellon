import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, mock, test } from "node:test";
import { buildUsageAnalytics, turnUsageLabel } from "@/lib/acp/usage-analytics";
import type { UsageSnapshot } from "@/lib/acp/protocol";
import { runAnthropicPrompt } from "@/lib/llm/providers/anthropic";
import { buildProjectContextPrompt, inspectProjectDirectory } from "@/lib/projects-server";

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
  mock.restoreAll();
});

function sseResponse(events: Array<Record<string, unknown>>): Response {
  const payload = events.map((ev) => `data: ${JSON.stringify(ev)}`).join("\n\n") + "\n\n";
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    }),
    { status: 200 },
  );
}

async function runAnthropicTest(options: {
  baseUrl: string;
  systemPrompt: string;
  history: Array<{ prompt: string; answer: string }>;
  userText?: string;
  events?: Array<Record<string, unknown>>;
}): Promise<{ body: Record<string, any>; usage?: Partial<UsageSnapshot> }> {
  let body: Record<string, any> = {};
  let usage: Partial<UsageSnapshot> | undefined;
  globalThis.fetch = async (_url, init) => {
    body = JSON.parse(String(init?.body ?? "{}"));
    return sseResponse(
      options.events ?? [
        { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } },
        { type: "message_delta", usage: { output_tokens: 10 } },
      ],
    );
  };
  await runAnthropicPrompt({
    providerId: "api",
    config: {
      preset: "anthropic",
      label: "Anthropic",
      standard: "anthropic",
      baseUrl: options.baseUrl,
    },
    baseUrl: options.baseUrl,
    apiKey: "test-key",
    model: "claude-sonnet-4-20250514",
    systemPrompt: options.systemPrompt,
    userText: options.userText ?? "Follow-up question",
    imageAttachments: [],
    history: options.history,
    sessionMode: "plan",
    callbacks: {
      onTextDelta() {},
      onUsage(u) {
        usage = u;
      },
      onDone() {},
      onError(err) {
        throw new Error(err);
      },
    },
  });
  return { body, usage };
}

test("anthropic emits ephemeral cache_control only for api.anthropic.com", async () => {
  const official = await runAnthropicTest({
    baseUrl: "https://API.ANTHROPIC.COM:443",
    systemPrompt: "Tutor system prompt",
    history: [
      { prompt: "Turn 1", answer: "Answer 1" },
      { prompt: "Turn 2", answer: "Answer 2" },
    ],
  });
  assert.deepEqual(official.body.system, [
    {
      type: "text",
      text: "Tutor system prompt",
      cache_control: { type: "ephemeral" },
    },
  ]);
  assert.equal(official.body.messages[0].content, "Turn 1");
  assert.equal(official.body.messages[1].content, "Answer 1");
  assert.equal(official.body.messages[2].content, "Turn 2");
  assert.deepEqual(official.body.messages[3].content, [
    { type: "text", text: "Answer 2", cache_control: { type: "ephemeral" } },
  ]);
  assert.equal(official.body.messages[4].content, "Follow-up question");

  for (const baseUrl of [
    "http://127.0.0.1:8080",
    "https://gateway.example.com/anthropic",
    "https://api.anthropic.com.evil.example",
  ]) {
    const custom = await runAnthropicTest({
      baseUrl,
      systemPrompt: "Tutor system prompt",
      history: [{ prompt: "Turn 1", answer: "Answer 1" }],
    });
    assert.equal(custom.body.system, "Tutor system prompt");
    assert.equal(JSON.stringify(custom.body).includes("cache_control"), false);
  }
});

test("anthropic skips empty system and empty history strings when placing cache_control", async () => {
  const emptyAll = await runAnthropicTest({
    baseUrl: "https://api.anthropic.com",
    systemPrompt: "   ",
    history: [{ prompt: "", answer: "" }],
  });
  assert.equal("system" in emptyAll.body, false);
  assert.equal(JSON.stringify(emptyAll.body).includes("cache_control"), false);

  const trailingEmpty = await runAnthropicTest({
    baseUrl: "https://api.anthropic.com",
    systemPrompt: "",
    history: [
      { prompt: "Keep me", answer: "Cached reply" },
      { prompt: "", answer: "" },
    ],
  });
  assert.equal("system" in trailingEmpty.body, false);
  assert.deepEqual(trailingEmpty.body.messages[1].content, [
    { type: "text", text: "Cached reply", cache_control: { type: "ephemeral" } },
  ]);
  assert.equal(trailingEmpty.body.messages[2].content, "");
});

test("anthropic parses cache_read_input_tokens and cache_creation_input_tokens for usage analytics", async () => {
  const { usage } = await runAnthropicTest({
    baseUrl: "https://api.anthropic.com",
    systemPrompt: "Tutor system prompt",
    history: [],
    events: [
      {
        type: "message_start",
        message: {
          usage: {
            input_tokens: 120,
            cache_creation_input_tokens: 800,
            cache_read_input_tokens: 4200,
            output_tokens: 0,
          },
        },
      },
      { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } },
      {
        type: "message_delta",
        usage: {
          output_tokens: 55,
          cache_read_input_tokens: 4200,
        },
      },
    ],
  });
  assert.deepEqual(usage, {
    inputTokens: 5120,
    outputTokens: 55,
    cachedReadTokens: 4200,
    totalTokens: 5175,
    contextUsed: 5175,
  });

  const snapshot: UsageSnapshot = {
    inputTokens: usage!.inputTokens!,
    outputTokens: usage!.outputTokens!,
    reasoningTokens: 0,
    cachedReadTokens: usage!.cachedReadTokens!,
    totalTokens: usage!.totalTokens!,
    contextUsed: usage!.contextUsed!,
    contextLimit: 200_000,
    costUsd: 0,
  };
  const report = buildUsageAnalytics({
    turnsByTrack: {},
    range: "24h",
    providerFilter: "all",
    localUsage: {
      quotas: [],
      fetchedAt: Date.now(),
      records: [
        {
          id: "t1",
          agentId: "api",
          sessionId: "s1",
          model: "claude-sonnet-4-20250514",
          timestampMs: Date.now(),
          inputTokens: snapshot.inputTokens,
          outputTokens: snapshot.outputTokens,
          reasoningTokens: 0,
          cachedReadTokens: snapshot.cachedReadTokens,
          costUsd: 0,
        },
      ],
    },
  });
  assert.equal(report.uncachedInputTokens, 920);
  assert.equal(report.cachedInputTokens, 4200);
  assert.equal(report.processedTokens, 5175);
  assert.equal(turnUsageLabel(snapshot), "920 new · 4.2K cached · 55 out · 5.2K context");
});

function makeTempProject(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mellon-proj-ctx-"));
}

function writeSkill(root: string, name: string, body: string): string {
  const dir = path.join(root, ".agents", "skills", name);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "SKILL.md");
  fs.writeFileSync(file, body);
  return file;
}

test("inspectProjectDirectory sorts skill entries in ASCII codepoint order", () => {
  const dir = makeTempProject();
  try {
    writeSkill(dir, "zeta", "zeta skill");
    writeSkill(dir, "beta", "beta skill");
    writeSkill(dir, "Alpha", "alpha skill");

    const origReaddir = fs.readdirSync;
    mock.method(fs, "readdirSync", (target: fs.PathLike, opts?: any) => {
      const result = origReaddir.call(fs, target, opts);
      if (String(target).endsWith(path.join(".agents", "skills")) && Array.isArray(result)) {
        return result.slice().sort((a: any, b: any) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
      }
      return result;
    });

    const inspected = inspectProjectDirectory(dir);
    assert.deepEqual(inspected.skillNames, ["Alpha", "beta", "zeta"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildProjectContextPrompt caches by file fingerprint and invalidates on edits", () => {
  const dir = makeTempProject();
  try {
    const agentsPath = path.join(dir, "AGENTS.md");
    fs.writeFileSync(agentsPath, "Initial project rule.");
    writeSkill(dir, "custom-study", "Study skill v1.");

    const readSpy = mock.method(fs, "readFileSync");
    const first = buildProjectContextPrompt(dir, "explain");
    const readsAfterFirst = readSpy.mock.callCount();
    assert.ok(readsAfterFirst > 0);
    assert.match(first, /Initial project rule\./);

    const second = buildProjectContextPrompt(dir, "explain");
    assert.equal(second, first);
    assert.equal(readSpy.mock.callCount(), readsAfterFirst);

    const updatedContent = "Updated project rule with extra detail.";
    fs.writeFileSync(agentsPath, updatedContent);
    const bumped = new Date(Date.now() + 2000);
    fs.utimesSync(agentsPath, bumped, bumped);

    const third = buildProjectContextPrompt(dir, "explain");
    assert.ok(readSpy.mock.callCount() > readsAfterFirst);
    assert.match(third, /Updated project rule with extra detail\./);

    writeSkill(dir, "new-user-skill", "Fresh skill added.");
    const fourth = buildProjectContextPrompt(dir, "explain");
    assert.match(fourth, /Fresh skill added\./);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildProjectContextPrompt prioritizes instructions and study skills over UI skills outside /code", () => {
  const dir = makeTempProject();
  try {
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "A".repeat(7_500));
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), "C".repeat(500));
    fs.writeFileSync(path.join(dir, "GEMINI.md"), "G".repeat(500));
    writeSkill(dir, "design-taste-frontend", "D".repeat(7_000));
    writeSkill(dir, "react-ui-stack", "R".repeat(7_000));
    writeSkill(dir, "taste-copywriting", "T".repeat(5_000));
    writeSkill(dir, "domain-math", "M".repeat(6_000));
    writeSkill(dir, "socratic-tutor", "S".repeat(6_000));
    writeSkill(dir, "active-recall-drill", "Q".repeat(6_000));

    const explainCtx = buildProjectContextPrompt(dir, "explain");
    const explainOrder = [...explainCtx.matchAll(/^### Project file: (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(explainOrder.slice(0, 6), [
      "AGENTS.md",
      "CLAUDE.md",
      "GEMINI.md",
      ".agents/skills/socratic-tutor/SKILL.md",
      ".agents/skills/active-recall-drill/SKILL.md",
      ".agents/skills/domain-math/SKILL.md",
    ]);
    assert.equal(explainOrder.includes(".agents/skills/design-taste-frontend/SKILL.md"), false);
    assert.equal(explainOrder.includes(".agents/skills/react-ui-stack/SKILL.md"), false);
    assert.equal(explainOrder.includes(".agents/skills/taste-copywriting/SKILL.md"), false);

    // Within a larger budget, UI/copywriting and user skills are preserved, never deleted.
    const fullExplain = buildProjectContextPrompt(dir, "explain", 60_000);
    const fullOrder = [...fullExplain.matchAll(/^### Project file: (.+)$/gm)].map((m) => m[1]);
    assert.equal(fullOrder.includes(".agents/skills/design-taste-frontend/SKILL.md"), true);
    assert.equal(fullOrder.includes(".agents/skills/react-ui-stack/SKILL.md"), true);
    assert.equal(fullOrder.includes(".agents/skills/taste-copywriting/SKILL.md"), true);
    assert.ok(
      fullOrder.indexOf(".agents/skills/domain-math/SKILL.md") <
        fullOrder.indexOf(".agents/skills/design-taste-frontend/SKILL.md"),
    );

    // In /code mode, deterministic ASCII order is kept without deprioritizing UI skills.
    const codeCtx = buildProjectContextPrompt(dir, "code", 60_000);
    const codeOrder = [...codeCtx.matchAll(/^### Project file: (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(codeOrder.slice(3, 9), [
      ".agents/skills/active-recall-drill/SKILL.md",
      ".agents/skills/design-taste-frontend/SKILL.md",
      ".agents/skills/domain-math/SKILL.md",
      ".agents/skills/react-ui-stack/SKILL.md",
      ".agents/skills/socratic-tutor/SKILL.md",
      ".agents/skills/taste-copywriting/SKILL.md",
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
