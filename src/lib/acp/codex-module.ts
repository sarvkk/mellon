import { PersistentCodexAppServerRuntime } from "./codex-app-server-runtime";
import type { AcpRuntimeLane } from "./study-lane";
import {
  pooledRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  PersistentAcpRuntime,
} from "./acp-runtime";
import { defaultEstimateTurnCostUsd } from "./provider-hooks";

function normalizeCodexToolEvent(update: Record<string, unknown>, base: LiveToolEvent): LiveToolEvent {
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

export function getCodexRuntime(cwd: string, lane: AcpRuntimeLane = "code") {
  return pooledRuntime(
    "codex",
    cwd,
    lane,
    () =>
      new PersistentCodexAppServerRuntime(
        cwd,
        lane,
        new PersistentAcpRuntime("codex", cwd, CODEX_HOOKS, lane),
      ),
  );
}
