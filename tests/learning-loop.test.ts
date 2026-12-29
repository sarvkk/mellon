import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { consent, disabled, setConsent, track } from "../src/lib/telemetry";
import { uuid } from "../src/lib/telemetry-schema";
import { createTurn, completeTurn } from "../src/lib/acp/turn-broker";
import worker from "../worker";
import { reminderDay, remind, reminderKey } from "../src/lib/reminder";
import { labShare } from "../src/lib/scar-tissue";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  mergeConceptsIntoGraph,
} from "../src/lib/knowledge-graph";

test("startup fails closed, consent gates each send and duplicate turn ends cannot resend", (t) => {
  const env = { ...process.env };
  const home = mkdtempSync(join(tmpdir(), "mellon-test-"));
  const calls: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push([
      url,
      JSON.parse(String(init.body)),
      init.redirect,
      !!init.signal,
    ]);
    throw new Error("offline");
  });
  t.after(() => {
    for (const key of Object.keys(process.env))
      if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  assert.equal(homedir(), home);
  for (const key of [
    "CI",
    "npm_lifecycle_event",
    "NODE_TEST_CONTEXT",
    "NODE_ENV",
    "DO_NOT_TRACK",
    "MELLON_TELEMETRY_ENABLED",
    "MELLON_E2E_SESSION_TOKEN",
  ])
    delete process.env[key];
  const path = join(home, ".mellon", "telemetry-id");
  track();
  assert.equal(consent(), false);
  assert.equal(existsSync(path), false);
  assert.equal(calls.length, 0);
  setConsent(true);
  for (const flag of [
    { CI: "true" },
    { NODE_ENV: "test" },
    { NEXT_PHASE: "phase-production-build" },
    { NODE_TEST_CONTEXT: "child" },
    { DO_NOT_TRACK: "1" },
    { MELLON_TELEMETRY_ENABLED: "false" },
  ]) {
    assert.ok(disabled({ ...process.env, ...flag } as NodeJS.ProcessEnv));
  }
  process.env.DO_NOT_TRACK = "1";
  track();
  delete process.env.DO_NOT_TRACK;
  assert.equal(calls.length, 0);
  track();
  const id = readFileSync(path, "utf8");
  assert.match(id, uuid);
  const turn = createTurn({
    agentId: "codex",
    prompt: "private",
    projectId: "private",
    trackId: "private",
    learningMode: "quiz",
  });
  assert.ok(completeTurn(turn.turnId, "done"));
  assert.equal(completeTurn(turn.turnId, "error"), false);
  setConsent(false);
  track();
  setConsent(true);
  writeFileSync(path, "not an id");
  track();
  const url = "https://ingest.mellonlab.space/v1/events";
  assert.deepEqual(calls, [
    [url, { event: "app_started", id }, "error", true],
    [
      url,
      {
        event: "turn_completed",
        id,
        agent: "codex",
        mode: "quiz",
        duration: "under10s",
        status: "done",
      },
      "error",
      true,
    ],
  ]);
});

test("Worker rejects extra data, oversized streams, invalid enums, methods and rate excess", async (t) => {
  const id = crypto.randomUUID();
  const start = { event: "app_started", id };
  const turn = {
    event: "turn_completed",
    id,
    agent: "other",
    mode: "quiz",
    duration: "minutePlus",
    status: "error",
  };
  const calls: unknown[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response();
    },
  );
  const limit = (success: boolean) => ({ limit: async () => ({ success }) });
  const env = {
    POSTHOG_KEY: "stub",
    BY_IP: limit(true),
    BY_INSTALL: limit(true),
  };
  const post = async (body: unknown, type = "application/json") =>
    (
      await worker.fetch(
        new Request("https://test/v1/events", {
          method: "POST",
          headers: { "content-type": type, "CF-Connecting-IP": "192.0.2.1" },
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        env,
      )
    ).status;
  assert.equal(
    (await worker.fetch(new Request("https://test/v1/events"), env)).status,
    405,
  );
  assert.equal(await post(start, "text/plain"), 415);
  for (const bad of [
    "{",
    " ".repeat(513) + JSON.stringify(start),
    [],
    null,
    { ...start, extra: "x" },
    { ...start, id: "private" },
    { ...turn, agent: ["codex"] },
    { ...turn, mode: "private" },
    { ...turn, duration: 999 },
    { ...turn, status: "trace" },
    { ...turn, code: "private" },
  ])
    assert.equal(await post(bad), 400);
  env.BY_IP = limit(false);
  assert.equal(await post(start), 429);
  env.BY_IP = limit(true);
  env.BY_INSTALL = limit(false);
  assert.equal(await post(turn), 429);
  env.BY_INSTALL = limit(true);
  assert.equal(await post(turn), 204);
  assert.deepEqual(calls, [
    {
      api_key: "stub",
      event: "turn_completed",
      properties: {
        distinct_id: id,
        agent: "other",
        mode: "quiz",
        duration: "minutePlus",
        status: "error",
        $geoip_disable: true,
        $process_person_profile: false,
      },
    },
  ]);
});

test("only a fresh positive count produces one local reminder per day", async (t) => {
  const now = () => new Date(2026, 9, 1, 9, 0);
  assert.equal(reminderDay("09:01", now(), null), null);
  assert.equal(reminderDay(null, now(), null), null);
  const map = new Map([[reminderKey, "09:00"]]);
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
  } as unknown as Storage;
  let totalDue = 0;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ triage: { totalDue } }),
  );
  const calls: number[] = [];
  const tick = () =>
    remind(
      storage,
      undefined,
      () => true,
      async (n) => {
        calls.push(n);
        return true;
      },
      now,
    );
  await tick();
  totalDue = 3;
  await tick();
  await tick();
  assert.deepEqual(calls, [3]);
});

test("repeated quiz evidence cannot schedule a second repetition", () => {
  const payload = {
    concepts: [
      { label: "Lookup", evidence: "example", outcome: "recalled" as const },
    ],
    edges: [],
  };
  const meta = {
    trackId: "t",
    turnId: "q",
    mode: "quiz" as const,
    nowMs: 10000,
  };
  const first = mergeConceptsIntoGraph(EMPTY_KNOWLEDGE_GRAPH, payload, meta);
  const replay = mergeConceptsIntoGraph(first, payload, {
    ...meta,
    nowMs: 20000,
  });
  assert.deepEqual(replay.nodes, first.nodes);
  assert.deepEqual(feedbackEvents(replay, "q", first), []);
});

test("lab share has a fixed public payload and Windows releases verify before upload", () => {
  assert.equal(labShare.length, 0);
  assert.equal(
    labShare().text,
    "I passed a Mellon lab · https://mellonlab.space",
  );
  assert.match(labShare().svg, /mellonlab.space/);
  const workflow = readFileSync(".github/workflows/release.yml", "utf8");
  assert.match(
    workflow,
    /windows\)[\s\S]+windows-latest[\s\S]+--win nsis --x64[\s\S]+Get-AuthenticodeSignature[\s\S]+upload-artifact/,
  );
});

import { promotions, feedbackEvents } from "../src/lib/learning-insights";

test("progress feedback requires a new quiz outcome and actual state change", () => {
  const payload = {
    concepts: [{ label: "Lookup", summary: "Search" }],
    edges: [],
  };
  const meta = { trackId: "t", turnId: "a", mode: "quiz" as const };
  const introduced = mergeConceptsIntoGraph(
    EMPTY_KNOWLEDGE_GRAPH,
    payload,
    meta,
  );
  const practiced = mergeConceptsIntoGraph(
    introduced,
    {
      concepts: [{ label: "Lookup", evidence: "reason", outcome: "recalled" }],
      edges: [],
    },
    { ...meta, turnId: "b" },
  );
  assert.match(
    JSON.stringify(promotions(introduced, practiced, "b")),
    /"from":"introduced".*"to":"practiced"/,
  );
  assert.equal(promotions(practiced, practiced, "b").length, 0);
  const mastered = mergeConceptsIntoGraph(
    practiced,
    {
      concepts: [
        { label: "Lookup", evidence: "applied", outcome: "transferred" },
      ],
      edges: [],
    },
    { ...meta, turnId: "c" },
  );
  assert.match(
    JSON.stringify(promotions(practiced, mastered, "c")),
    /"from":"practiced".*"to":"mastered"/,
  );
  assert.equal(promotions(practiced, mastered, "b").length, 0);
});

import { quizChoices } from "../src/lib/quiz-choices";
import { reduceTurnEvent, resetTurnForReplay, trimTurnForPersistence } from "../src/lib/client-runtime/reconcile";
import type { HarnessTurn } from "../src/lib/acp/protocol";

test("explicit quiz choices only, ignoring hidden evidence and malformed lists", () => {
  assert.deepEqual(quizChoices("Q?\nChoices:\n1. Left\n2. Right\n<mellon-concepts>{}</mellon-concepts>"), [1,2]);
  assert.deepEqual(quizChoices("Explanation\n1. left\n2. right"), []);
  assert.deepEqual(quizChoices("Choices:\n1. left\n3. right"), []);
});

test("activity preserves interleaving, first appearance, updates and replay", () => {
  let turn = resetTurnForReplay({} as HarnessTurn);
  for (const [event, data] of [
    ["tool", {id:"a", status:"running"}], ["thinking", {id:"b", label:"first"}],
    ["plan", {steps:[]}], ["tool", {id:"a", status:"done"}],
    ["thinking", {id:"b", label:" second"}], ["plan", {steps:[], title:"updated"}],
  ] as const) turn = reduceTurnEvent(turn,event,data,"codex").turn;
  const saved = trimTurnForPersistence(turn);
  assert.deepEqual([saved.toolCalls[0].activityOrder, saved.thinkingSteps[0].activityOrder, saved.taskPlan?.activityOrder], [0,1,2]);
  assert.equal(saved.thinkingSteps[0].label, "first second");
  assert.equal(saved.taskPlan?.title, "updated");
  assert.equal(resetTurnForReplay(saved).taskPlan, undefined);
});

test("rawWireEvents stay live in memory but are stripped when persisting", () => {
  const frame1 = { timestamp: "2026-12-29T09:00:00.000Z", direction: "out" as const, payload: { id: 1 } };
  const frame2 = { timestamp: "2026-12-29T09:00:00.050Z", direction: "in" as const, payload: { id: 1 } };
  let turn = resetTurnForReplay({} as HarnessTurn);
  turn = reduceTurnEvent(turn, "wire", frame1, "codex").turn;
  turn = reduceTurnEvent(turn, "wire", frame2, "codex").turn;
  assert.deepEqual(turn.rawWireEvents, [frame1, frame2]);

  const saved = trimTurnForPersistence(turn);
  assert.deepEqual(saved.rawWireEvents, []);
  assert.deepEqual(turn.rawWireEvents, [frame1, frame2]);
});

test("direct transfer and gap recovery receive feedback without re-counting evidence", () => {
  const meta = {trackId:"track", mode:"quiz" as const};
  for (const mastery of ["introduced","gap"] as const) {
    const before = mergeConceptsIntoGraph(EMPTY_KNOWLEDGE_GRAPH, {concepts:[{label:"Lookup", mastery}],edges:[]}, {...meta,turnId:"first"});
    const after = mergeConceptsIntoGraph(before, {concepts:[{label:"Lookup", outcome: mastery === "gap" ? "recalled" : "transferred", evidence:"reason"}],edges:[]}, {...meta,turnId:"second"});
    const [move] = promotions(before, after, "second");
    assert.equal(move.from, mastery);
    assert.equal(move.to, mastery === "gap" ? "practiced" : "mastered");
    assert.ok(move.review);
    assert.deepEqual(feedbackEvents(after, "second", after), []);
  }
});
