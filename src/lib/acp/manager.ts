import {
  getPersistentAcpRuntime,
  type LiveAcpCallbacks,
  type LiveToolEvent,
  type PersistentAcpRuntime,
} from "./acp-runtime";
import { detectInstalledAcpAgents, resolveAcpBinary, type ResolvedAcpBinary } from "./binaries";
import { getClaudeRuntime } from "./claude-module";
import { getCodexRuntime } from "./codex-module";
import { getCopilotRuntime, normalizeCopilotSessionInfo } from "./copilot-module";
import { getOpenCodeRuntime, normalizeOpenCodeSessionInfo } from "./opencode-module";
import type { AcpAgentId, AcpAttachment, AcpSessionInfo, AcpSessionMode } from "./protocol";

export { detectInstalledAcpAgents, resolveAcpBinary, type ResolvedAcpBinary };
export type { LiveAcpCallbacks, LiveToolEvent };

function resolveCwd(cwd?: string): string {
  return cwd || process.env.ACP_DEFAULT_CWD || process.cwd();
}

function getRuntimeForAgent(agentId: AcpAgentId, cwd: string): PersistentAcpRuntime {
  if (agentId === "claude") return getClaudeRuntime(cwd);
  if (agentId === "codex") return getCodexRuntime(cwd);
  if (agentId === "copilot") return getCopilotRuntime(cwd);
  if (agentId === "opencode") return getOpenCodeRuntime(cwd);
  return getPersistentAcpRuntime("agy", cwd);
}

function normalizeSessionInfo(agentId: AcpAgentId, info: AcpSessionInfo): AcpSessionInfo {
  if (agentId === "opencode") return normalizeOpenCodeSessionInfo(info);
  if (agentId === "copilot") return normalizeCopilotSessionInfo(info);
  return info;
}

/**
 * Probes an ACP runtime for its live configOptions (models, modes, effort)
 * so the UI can populate pickers before the first prompt is sent.
 */
export async function probeAcpSessionInfo(
  agentId: AcpAgentId,
  cwd?: string,
): Promise<AcpSessionInfo> {
  const runtime = getRuntimeForAgent(agentId, resolveCwd(cwd));
  const info = await runtime.probeSessionInfo();
  return normalizeSessionInfo(agentId, info);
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
  const runtime = getRuntimeForAgent(agentId, resolveCwd(options.cwd));

  await runtime.runPrompt({
    trackId,
    prompt,
    systemContext,
    sessionMode,
    model,
    effort,
    attachments: options.attachments,
    callbacks: {
      ...callbacks,
      onSession: (info) => callbacks.onSession?.(normalizeSessionInfo(agentId, info)),
    },
  });
}

export function cancelLiveAcpPrompt(agentId: AcpAgentId, trackId: string, cwd?: string): boolean {
  const runtime = getRuntimeForAgent(agentId, resolveCwd(cwd));
  return runtime.cancelTrack(trackId);
}

export function resetLiveAcpTrack(agentId: AcpAgentId, trackId: string, cwd?: string): void {
  const runtime = getRuntimeForAgent(agentId, resolveCwd(cwd));
  runtime.resetTrack(trackId);
}
