import test from "node:test";
import assert from "node:assert/strict";
import { parseUrlNavState, serializeUrlNavState } from "@/lib/url-nav-state";
import {
  getPerfSnapshot,
  markAnswerReceived,
  markComposerUsable,
  markModelReady,
  resetPerfMetricsForTest,
} from "@/lib/perf-metrics";

test("parseUrlNavState accepts allowlisted enums and ignores unknown or sensitive params", () => {
  const state = parseUrlNavState(
    "?panel=graph&graphView=queue&graphMastery=due&graphScope=track&packDifficulty=starter&prompt=secret&cwd=/home/user",
  );
  assert.deepEqual(state, {
    panel: "graph",
    graphView: "queue",
    graphMastery: "due",
    graphScope: "track",
    packDifficulty: "starter",
  });

  const invalid = parseUrlNavState("?panel=settings&graphView=4d&packDifficulty=../../etc/passwd");
  assert.deepEqual(invalid, {});
});

test("serializeUrlNavState omits defaults and drops rejected values without leaking sensitive keys", () => {
  const withQueue = serializeUrlNavState("", {
    panel: "graph",
    graphView: "queue",
    graphMastery: "due",
    graphScope: "all",
  });
  assert.equal(withQueue, "?panel=graph&graphView=queue&graphMastery=due");

  const cleared = serializeUrlNavState(withQueue, {
    panel: null,
    graphView: "2d",
    graphMastery: "all",
  });
  assert.equal(cleared, "");

  const rejected = serializeUrlNavState("", {
    panel: "packs",
    packDifficulty: "not-a-level",
  });
  assert.equal(rejected, "?panel=packs");
});

test("perf-metrics tracks cold start, model readiness, and first answer separately", () => {
  resetPerfMetricsForTest();
  markComposerUsable();
  const afterComposer = getPerfSnapshot();
  assert.equal(typeof afterComposer.coldStartToComposerMs, "number");
  assert.equal(afterComposer.modelReadinessMs, null);
  assert.equal(afterComposer.firstAnswerMs, null);

  markModelReady(142.34);
  const afterModel = getPerfSnapshot();
  assert.equal(afterModel.lastModelProbeMs, 142.3);
  assert.equal(typeof afterModel.modelReadinessMs, "number");

  markAnswerReceived(512.76);
  markAnswerReceived(180.12);
  const afterAnswers = getPerfSnapshot();
  assert.equal(afterAnswers.firstAnswerMs, 512.8);
  assert.equal(afterAnswers.lastAnswerMs, 180.1);
});
