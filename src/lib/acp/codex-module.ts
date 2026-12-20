import {
  getPersistentAcpRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";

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

const CODEX_HOOKS: AcpProviderHooks = {
  alwaysSetModel: false,
  normalizeToolEvent: normalizeCodexToolEvent,
};

export function getCodexRuntime(cwd: string): PersistentAcpRuntime {
  return getPersistentAcpRuntime("codex", cwd, CODEX_HOOKS);
}
