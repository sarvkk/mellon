import type { AcpRuntimeLane } from "./study-lane";
import {
  getPersistentAcpRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import { defaultEstimateTurnCostUsd } from "./provider-hooks";

function normalizeClaudeToolEvent(
  update: Record<string, unknown>,
  base: LiveToolEvent,
): LiveToolEvent {
  const kind = String(update.kind || base.kind || "").toLowerCase();
  if (kind === "bash" || kind === "terminal") return { ...base, kind: "terminal" };
  if (kind === "read" || kind === "grep" || kind === "glob") return { ...base, kind: "search" };
  if (kind === "edit" || kind === "write") return { ...base, kind: "edit" };
  return base;
}

export const CLAUDE_HOOKS: AcpProviderHooks = {
  env: {
    CLAUDE_AGENT_ACP_EXPERIMENTAL_V2: process.env.CLAUDE_AGENT_ACP_EXPERIMENTAL_V2 ?? "1",
  },
  alwaysSetModel: false,
  normalizeToolEvent: normalizeClaudeToolEvent,
  estimateTurnCostUsd: (model, inputTokens, outputTokens) =>
    defaultEstimateTurnCostUsd("claude", model, inputTokens, outputTokens),
};

export function getClaudeRuntime(cwd: string, lane: AcpRuntimeLane = "code"): PersistentAcpRuntime {
  return getPersistentAcpRuntime("claude", cwd, CLAUDE_HOOKS, undefined, lane);
}
