import {
  AcpRpcError,
  getPersistentAcpRuntime,
  type AcpProviderHooks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import { DEFAULT_MODELS_BY_AGENT, type AcpSessionInfo } from "./protocol";
import { defaultEstimateTurnCostUsd } from "./provider-hooks";

const COPILOT_META_NAMESPACE = "github.com/copilot";

const COPILOT_CAPABILITIES_META: Record<string, unknown> = {
  [COPILOT_META_NAMESPACE]: {
    events: [
      "subagent.started",
      "subagent.completed",
      "subagent.failed",
      "assistant.message_delta",
      "assistant.reasoning_delta",
      "session.compaction_complete",
      "assistant.turn_start",
      "assistant.idle",
      "tool.execution_start",
    ],
  },
};

const COPILOT_LOST_SESSION_PATTERNS = [
  "session event delivery failed: session not found:",
  "session lock unavailable during is_session_generation_current: acquisition timed out",
];

const SEARCH_TOOLS = new Set(["glob", "grep", "rg"]);

function isCopilotLostSessionError(err: AcpRpcError): boolean {
  if (err.method !== "session/prompt" || err.code !== -32603) return false;
  const details =
    typeof err.data === "object" && err.data && "details" in err.data
      ? String((err.data as { details?: unknown }).details ?? "")
      : "";
  return [err.message, details].some((text) =>
    COPILOT_LOST_SESSION_PATTERNS.some((pattern) => text.includes(pattern)),
  );
}

function normalizeCopilotToolEvent(
  update: Record<string, unknown>,
  base: LiveToolEvent,
): LiveToolEvent {
  const rawInput =
    typeof update.rawInput === "object" && update.rawInput
      ? (update.rawInput as Record<string, unknown>)
      : undefined;
  const mcpServer =
    typeof update.mcpServerName === "string"
      ? update.mcpServerName.trim()
      : typeof rawInput?.mcpServerName === "string"
        ? rawInput.mcpServerName.trim()
        : "";
  const mcpTool =
    typeof update.mcpToolName === "string"
      ? update.mcpToolName.trim()
      : typeof rawInput?.mcpToolName === "string"
        ? rawInput.mcpToolName.trim()
        : "";

  if (mcpServer && mcpTool) {
    return {
      ...base,
      kind: "mcp",
      title: `${mcpServer} · ${mcpTool}`,
    };
  }

  const toolName = String(update.toolName || base.title || "").toLowerCase();
  if (SEARCH_TOOLS.has(toolName)) {
    return {
      ...base,
      kind: "search",
    };
  }

  return base;
}

export const COPILOT_HOOKS: AcpProviderHooks = {
  clientCapabilitiesMeta: COPILOT_CAPABILITIES_META,
  alwaysSetModel: true,
  shouldRestartAfterError: isCopilotLostSessionError,
  normalizeToolEvent: normalizeCopilotToolEvent,
  normalizeSessionInfo: normalizeCopilotSessionInfo,
  estimateTurnCostUsd: (model, inputTokens, outputTokens) =>
    defaultEstimateTurnCostUsd("copilot", model, inputTokens, outputTokens),
};

export function getCopilotRuntime(cwd: string, trackId?: string): PersistentAcpRuntime {
  return getPersistentAcpRuntime("copilot", cwd, COPILOT_HOOKS, trackId);
}

/**
 * Copilot CLI omits `model` from `session/new` configOptions on some versions even though
 * `session/set_model` succeeds. Inject the Copilot model catalog when absent so the UI
 * picker is always populated.
 */
export function normalizeCopilotSessionInfo(info: AcpSessionInfo): AcpSessionInfo {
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
        currentValue: "auto",
        options: DEFAULT_MODELS_BY_AGENT.copilot,
      },
      ...info.configOptions,
    ],
  };
}
