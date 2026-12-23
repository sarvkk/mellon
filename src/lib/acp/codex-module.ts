import {
  getPersistentAcpRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import { defaultEstimateTurnCostUsd } from "./provider-hooks";

function normalizeCodexToolEvent(
  update: Record<string, unknown>,
  base: LiveToolEvent,
): LiveToolEvent {
  const kind = String(update.kind || base.kind || "").toLowerCase();
  if (kind === "shell" || kind === "exec" || kind === "command") {
    return { ...base, kind: "terminal" };
  }
  if (kind === "search" || kind === "read" || kind === "find") {
    return { ...base, kind: "search" };
  }
  return base;
}

export const CODEX_HOOKS: AcpProviderHooks = {
  alwaysSetModel: false,
  normalizeToolEvent: normalizeCodexToolEvent,
  estimateTurnCostUsd: (model, inputTokens, outputTokens) =>
    defaultEstimateTurnCostUsd("codex", model, inputTokens, outputTokens),
};

export function getCodexRuntime(cwd: string, trackId?: string): PersistentAcpRuntime {
  return getPersistentAcpRuntime("codex", cwd, CODEX_HOOKS, trackId);
}
