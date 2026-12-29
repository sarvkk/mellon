import type { AcpAgentId, AcpSessionInfo, UsageSnapshot } from "./protocol";
import type { AcpRpcError } from "./errors";
import type { LivePermissionRequest } from "./permission-broker";

export interface LiveToolEvent {
  id: string;
  title: string;
  kind?: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface LiveAcpCallbacks {
  onWire: (direction: "out" | "in", payload: unknown) => void;
  onThinking: (text: string) => void;
  onTextDelta: (chunk: string) => void;
  onToolEvent: (event: LiveToolEvent) => void;
  onPermissionRequest?: (request: LivePermissionRequest) => void;
  onSession?: (info: AcpSessionInfo) => void;
  onUsage?: (usage: Partial<UsageSnapshot>) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

/**
 * Provider-specific quirks live behind these hooks so the runtime and UI only
 * deal with normalized sessions, tools, errors, and capabilities.
 */
export interface AcpProviderHooks {
  extraArgs?: string[];
  /** Extra environment variables passed to the spawned ACP child process */
  env?: Record<string, string>;
  /** Extra _meta sent inside initialize.params.clientCapabilities */
  clientCapabilitiesMeta?: Record<string, unknown>;
  /** Always explicitly apply selected model on each turn (e.g. Copilot CLI) */
  alwaysSetModel?: boolean;
  /** Return true when a session/prompt error means the runtime lost its session and should restart */
  shouldRestartAfterError?: (err: AcpRpcError) => boolean;
  /** Optional provider-specific normalization for tool_call / tool_call_update */
  normalizeToolEvent?: (update: Record<string, unknown>, base: LiveToolEvent) => LiveToolEvent;
  /** Optional provider-specific normalization for session config options / models */
  normalizeSessionInfo?: (info: AcpSessionInfo) => AcpSessionInfo;
  /** Optional provider-specific pricing model; defaults to the shared estimator */
  estimateTurnCostUsd?: (
    model: string | undefined,
    inputTokens: number,
    outputTokens: number,
  ) => number;
}

export function defaultEstimateTurnCostUsd(
  agentId: AcpAgentId,
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
): number {
  const m = (model || "").toLowerCase();
  if (m.includes("free") || agentId === "copilot" || agentId === "agy" || agentId === "local") {
    return 0;
  }
  const inputRate = m.includes("opus") ? 15 : m.includes("sonnet") ? 3 : 1.5;
  const outputRate = m.includes("opus") ? 75 : m.includes("sonnet") ? 15 : 6;
  return Number(((inputTokens * inputRate + outputTokens * outputRate) / 1_000_000).toFixed(6));
}
