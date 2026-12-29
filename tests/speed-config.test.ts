import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveSpeedForSession,
  speedConfigFor,
  type AcpSessionInfo,
} from "@/lib/acp/protocol";
import { streamRequestSchema } from "@/lib/wire";

function sessionWithConfig(configOptions: AcpSessionInfo["configOptions"]): AcpSessionInfo {
  return {
    sessionId: "test-session",
    availableModes: [],
    configOptions,
  };
}

test("speedConfigFor finds speed, service_tier, or category speed options", () => {
  assert.equal(speedConfigFor(undefined), undefined);
  assert.equal(
    speedConfigFor(
      sessionWithConfig([
        { id: "model", name: "Model", type: "select", category: "model", currentValue: "gpt-5" },
      ]),
    ),
    undefined,
  );

  const byId = speedConfigFor(
    sessionWithConfig([
      {
        id: "speed",
        name: "Speed",
        type: "select",
        currentValue: "default",
        options: [
          { value: "default", name: "Default" },
          { value: "fast", name: "Fast" },
        ],
      },
    ]),
  );
  assert.equal(byId?.id, "speed");

  const byServiceTier = speedConfigFor(
    sessionWithConfig([
      {
        id: "service_tier",
        name: "Service tier",
        type: "select",
        currentValue: "default",
        options: [
          { value: "default", name: "Default" },
          { value: "fast", name: "Fast" },
        ],
      },
    ]),
  );
  assert.equal(byServiceTier?.id, "service_tier");

  const byCategory = speedConfigFor(
    sessionWithConfig([
      {
        id: "tier",
        name: "Tier",
        type: "select",
        category: "speed",
        currentValue: "default",
        options: [
          { value: "default", name: "Default" },
          { value: "fast", name: "Fast" },
        ],
      },
    ]),
  );
  assert.equal(byCategory?.id, "tier");
});

test("resolveSpeedForSession hides single-option configs and never defaults to fast", () => {
  const noSpeed = sessionWithConfig([
    { id: "model", name: "Model", type: "select", currentValue: "claude" },
  ]);
  assert.deepEqual(resolveSpeedForSession(noSpeed, "fast"), { options: [], value: undefined });

  const singleOption = sessionWithConfig([
    {
      id: "speed",
      name: "Speed",
      type: "select",
      currentValue: "default",
      options: [{ value: "default", name: "Default" }],
    },
  ]);
  assert.deepEqual(resolveSpeedForSession(singleOption, "fast"), {
    options: [],
    value: undefined,
  });

  // Unprobed session keeps an explicit saved selection, otherwise stays unset.
  assert.deepEqual(resolveSpeedForSession(undefined, undefined), {
    options: [],
    value: undefined,
  });
  assert.deepEqual(resolveSpeedForSession(undefined, "fast"), {
    options: [],
    value: "fast",
  });

  // Even if "fast" is listed first and currentValue is unset, fall back to "default".
  const fastFirst = sessionWithConfig([
    {
      id: "speed",
      name: "Speed",
      type: "select",
      options: [
        { value: "fast", name: "Fast" },
        { value: "default", name: "Default" },
      ],
    },
  ]);
  assert.equal(resolveSpeedForSession(fastFirst, undefined).value, "default");
  assert.equal(resolveSpeedForSession(fastFirst, "stale-tier").value, "default");
  assert.equal(resolveSpeedForSession(fastFirst, "fast").value, "fast");
});

test("resolveSpeedForSession honors session currentValue and valid user selections", () => {
  const codex = sessionWithConfig([
    {
      id: "speed",
      name: "Speed",
      type: "select",
      currentValue: "default",
      options: [
        { value: "default", name: "Default" },
        { value: "fast", name: "Fast" },
      ],
    },
  ]);
  assert.equal(resolveSpeedForSession(codex, undefined).value, "default");
  assert.equal(resolveSpeedForSession(codex, "fast").value, "fast");
  assert.equal(resolveSpeedForSession(codex, "default").value, "default");
  assert.equal(resolveSpeedForSession(codex, undefined).options.length, 2);

  const envFast = sessionWithConfig([
    {
      id: "speed",
      name: "Speed",
      type: "select",
      currentValue: "fast",
      options: [
        { value: "default", name: "Default" },
        { value: "fast", name: "Fast" },
      ],
    },
  ]);
  assert.equal(resolveSpeedForSession(envFast, undefined).value, "fast");
  assert.equal(resolveSpeedForSession(envFast, "default").value, "default");
});

test("streamRequestSchema accepts speed and serviceTier fields together", () => {
  const parsed = streamRequestSchema.parse({
    prompt: "Explain B-trees",
    agentId: "codex",
    speed: "fast",
    serviceTier: "fast",
  });
  assert.equal(parsed.speed, "fast");
  assert.equal(parsed.serviceTier, "fast");
});
