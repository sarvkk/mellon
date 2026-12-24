import {
  type AcpProviderHooks,
  type LiveToolEvent,
} from "./acp-runtime";
import { DEFAULT_MODELS_BY_AGENT, type AcpSessionInfo } from "./protocol";
import { defaultEstimateTurnCostUsd } from "./provider-hooks";

function normalizeGrokToolEvent(
  update: Record<string, unknown>,
  base: LiveToolEvent,
): LiveToolEvent {
  const kind = String(update.kind || base.kind || "").toLowerCase();
  if (kind === "bash" || kind === "shell" || kind === "exec" || kind === "command") {
    return { ...base, kind: "terminal" };
  }
  if (kind === "read" || kind === "grep" || kind === "glob" || kind === "search" || kind === "find") {
    return { ...base, kind: "search" };
  }
  return base;
}

/**
 * Inject default Grok Build models if `grok agent stdio` omits a model
 * configOption in `session/new` so the prompt bar picker stays populated.
 */
export function normalizeGrokSessionInfo(info: AcpSessionInfo): AcpSessionInfo {
  const hasModel = info.configOptions.some((c) => c.id === "model" || c.category === "model");
  if (hasModel) return info;
  return {
    ...info,
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: DEFAULT_MODELS_BY_AGENT.grok[0]?.value,
        options: DEFAULT_MODELS_BY_AGENT.grok,
      },
      ...info.configOptions,
    ],
  };
}

export const GROK_HOOKS: AcpProviderHooks = {
  alwaysSetModel: false,
  normalizeToolEvent: normalizeGrokToolEvent,
  normalizeSessionInfo: normalizeGrokSessionInfo,
  estimateTurnCostUsd: (model, inputTokens, outputTokens) =>
    defaultEstimateTurnCostUsd("grok", model, inputTokens, outputTokens),
};
