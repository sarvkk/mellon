import {
  getPersistentAcpRuntime,
  listPersistentAcpRuntimes,
  type LiveAcpCallbacks,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import { detectInstalledAcpAgents } from "./binaries";
import { CLAUDE_HOOKS, getClaudeRuntime } from "./claude-module";
import { CODEX_HOOKS, getCodexRuntime } from "./codex-module";
import { COPILOT_HOOKS, getCopilotRuntime } from "./copilot-module";
import { GROK_HOOKS } from "./grok-module";
import {
  cancelGrokSdkPrompt,
  probeGrokSdkSessionInfo,
  runGrokSdkPrompt,
} from "./grok-sdk-runtime";
import { OPENCODE_HOOKS, getOpenCodeRuntime } from "./opencode-module";
import { defaultEstimateTurnCostUsd, type AcpProviderHooks } from "./provider-hooks";
import type { AcpAgentId, AcpAttachment, AcpSessionInfo, AcpSessionMode } from "./protocol";

export { detectInstalledAcpAgents };
export type { LiveAcpCallbacks };

function resolveCwd(cwd?: string): string {
  return cwd || process.env.ACP_DEFAULT_CWD || process.cwd();
}

function getRuntimeForAgent(agentId: AcpAgentId, cwd: string, trackId?: string): PersistentAcpRuntime {
  if (agentId === "claude") return getClaudeRuntime(cwd, trackId);
  if (agentId === "codex") return getCodexRuntime(cwd, trackId);
  if (agentId === "copilot") return getCopilotRuntime(cwd, trackId);
  if (agentId === "opencode") return getOpenCodeRuntime(cwd, trackId);
  return getPersistentAcpRuntime("agy", cwd, undefined, trackId);
}

/**
 * Returns already-warmed ACP session info (models/modes/effort) for `cwd`
 * without spawning processes or waiting on network/stdio I/O.
 */
export function getWarmAcpSessionsForCwd(cwd?: string): Partial<Record<AcpAgentId, AcpSessionInfo>> {
  const resolved = resolveCwd(cwd);
  const out: Partial<Record<AcpAgentId, AcpSessionInfo>> = {};
  for (const runtime of listPersistentAcpRuntimes()) {
    if (runtime.cwd !== resolved || out[runtime.agentId]) continue;
    const info = runtime.getWarmSessionInfo();
    if (info) out[runtime.agentId] = info;
  }
  return out;
}

/**
 * Probes an ACP runtime for its live configOptions (models, modes, effort)
 * so the UI can populate pickers before the first prompt is sent.
 */
export async function probeAcpSessionInfo(
  agentId: AcpAgentId,
  cwd?: string,
): Promise<AcpSessionInfo> {
  if (agentId === "grok") return probeGrokSdkSessionInfo();
  const runtime = getRuntimeForAgent(agentId, resolveCwd(cwd));
  return runtime.probeSessionInfo();
}

/**
 * Runs a live prompt over the persistent runtime for `agentId`, reusing the
 * ACP session mapped to `trackId` for multi-turn conversation continuity.
 */
export async function runLiveAcpPrompt(options: {
  agentId: AcpAgentId;
  trackId?: string;
  prompt: string;
  systemContext?: string;
  sessionMode: AcpSessionMode;
  model?: string;
  effort?: string;
  cwd?: string;
  attachments?: AcpAttachment[];
  callbacks: LiveAcpCallbacks;
}): Promise<void> {
  const { agentId, prompt, systemContext, sessionMode, model, effort, callbacks } = options;
  const trackId = options.trackId || "default";
  const resolvedCwd = resolveCwd(options.cwd);

  if (agentId === "grok") {
    await runGrokSdkPrompt({
      trackId,
      prompt,
      systemContext,
      sessionMode,
      model,
      effort,
      cwd: resolvedCwd,
      attachments: options.attachments,
      callbacks,
    });
    return;
  }

  const runtime = getRuntimeForAgent(agentId, resolvedCwd, trackId);

  await runtime.runPrompt({
    trackId,
    prompt,
    systemContext,
    sessionMode,
    model,
    effort,
    attachments: options.attachments,
    callbacks,
  });
}

export function cancelLiveAcpPrompt(agentId: AcpAgentId, trackId: string, cwd?: string): boolean {
  const resolvedCwd = resolveCwd(cwd);
  if (agentId === "grok") return cancelGrokSdkPrompt(trackId, resolvedCwd);
  const runtime = getRuntimeForAgent(agentId, resolvedCwd, trackId);
  return runtime.cancelTrack(trackId);
}


function hooksForAgent(agentId: AcpAgentId): AcpProviderHooks | undefined {
  switch (agentId) {
    case "claude":
      return CLAUDE_HOOKS;
    case "codex":
      return CODEX_HOOKS;
    case "copilot":
      return COPILOT_HOOKS;
    case "grok":
      return GROK_HOOKS;
    case "opencode":
      return OPENCODE_HOOKS;
    default:
      return undefined;
  }
}

/**
 * Provider-owned cost estimation so route handlers never special-case
 * free tiers or per-model pricing.
 */
export function estimateTurnCostUsdForAgent(
  agentId: AcpAgentId,
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
): number {
  const hook = hooksForAgent(agentId)?.estimateTurnCostUsd;
  if (hook) return hook(model, inputTokens, outputTokens);
  return defaultEstimateTurnCostUsd(agentId, model, inputTokens, outputTokens);
}
