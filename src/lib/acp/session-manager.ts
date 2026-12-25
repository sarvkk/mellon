import type {
  AcpConfigOption,
  AcpSessionInfo,
  AcpSessionMode,
  JsonRpcResponse,
} from "./protocol";
import type { LiveAcpCallbacks } from "./provider-hooks";

export interface TrackSessionEntry {
  sessionId: string;
  info: AcpSessionInfo;
}

export type SessionRequest = (
  method: string,
  params?: Record<string, unknown>,
  timeoutMs?: number,
) => Promise<JsonRpcResponse>;

export function findModeId(
  sessionMode: AcpSessionMode,
  modes: { id: string; name: string }[],
): string | undefined {
  const pick = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const found = modes.find((m) => pattern.test(m.id) || pattern.test(m.name));
      if (found) return found.id;
    }
    return undefined;
  };
  if (sessionMode === "plan") return pick([/plan/i]);
  if (sessionMode === "accept-edits") {
    return (
      pick([/accept[-_ ]?edits/i, /#autopilot/i, /autopilot/i, /\bauto\b/i]) ??
      pick([/default/i, /#agent/i, /\bbuild\b/i])
    );
  }
  return pick([/\bdefault\b/i, /#agent/i, /\bbuild\b/i]);
}

export function findModeConfigValue(
  sessionMode: AcpSessionMode,
  options: { value: string; name: string }[],
): string | undefined {
  const pick = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const found = options.find((o) => pattern.test(o.value) || pattern.test(o.name));
      if (found) return found.value;
    }
    return undefined;
  };
  if (sessionMode === "plan") return pick([/plan/i]);
  if (sessionMode === "accept-edits") {
    return (
      pick([/accept[-_ ]?edits/i, /#autopilot/i, /autopilot/i, /\bauto\b/i]) ??
      pick([/default/i, /#agent/i, /\bbuild\b/i])
    );
  }
  return pick([/\bdefault\b/i, /#agent/i, /\bbuild\b/i]);
}

/**
 * Tracks per-track ACP session bindings, active callbacks, priming state, and
 * applies session config options (mode, model, effort) through the transport.
 */
export class AcpSessionManager {
  private readonly sessionsByTrack = new Map<string, TrackSessionEntry>();
  private readonly trackBySessionId = new Map<string, string>();
  private readonly primedContextBySession = new Map<string, string>();
  private readonly activeCallbacks = new Map<string, LiveAcpCallbacks>();
  private lastKnownSessionInfo: AcpSessionInfo | null = null;

  getSessionForTrack(trackId: string): TrackSessionEntry | undefined {
    return this.sessionsByTrack.get(trackId);
  }

  getTrackForSession(sessionId: string): string | undefined {
    return this.trackBySessionId.get(sessionId);
  }

  getInfoForSession(sessionId: string): AcpSessionInfo | undefined {
    const trackId = this.trackBySessionId.get(sessionId);
    return trackId ? this.sessionsByTrack.get(trackId)?.info : undefined;
  }

  resolveCallbacks(sessionId: string): LiveAcpCallbacks | undefined {
    return (
      (sessionId && this.activeCallbacks.get(sessionId)) ||
      (this.activeCallbacks.size === 1
        ? Array.from(this.activeCallbacks.values())[0]
        : undefined)
    );
  }

  setActiveCallbacks(sessionId: string, callbacks: LiveAcpCallbacks): void {
    this.activeCallbacks.set(sessionId, callbacks);
  }

  removeActiveCallbacks(sessionId: string): void {
    this.activeCallbacks.delete(sessionId);
  }

  isPrimed(sessionId: string, contextKey?: string): boolean {
    const primed = this.primedContextBySession.get(sessionId);
    if (contextKey === undefined) return primed !== undefined;
    return primed === contextKey;
  }

  markPrimed(sessionId: string, contextKey = ""): void {
    this.primedContextBySession.set(sessionId, contextKey);
  }

  getLastKnownSessionInfo(): AcpSessionInfo | null {
    return this.lastKnownSessionInfo;
  }

  hasNonProbeSessions(): boolean {
    for (const trackId of this.sessionsByTrack.keys()) {
      if (trackId !== "__probe__") return true;
    }
    return false;
  }

  /**
   * Rebinds an untouched `__probe__` session to a real track so the first turn
   * reuses the already-created ACP session instead of paying another `session/new`.
   */
  adoptProbeSession(trackId: string): TrackSessionEntry | undefined {
    if (trackId === "__probe__") return undefined;
    const probe = this.sessionsByTrack.get("__probe__");
    if (!probe || this.primedContextBySession.has(probe.sessionId)) return undefined;
    this.sessionsByTrack.delete("__probe__");
    this.sessionsByTrack.set(trackId, probe);
    this.trackBySessionId.set(probe.sessionId, trackId);
    return probe;
  }

  registerSession(trackId: string, result: Record<string, unknown>): TrackSessionEntry {
    const sessionId = String(result.sessionId || result.session_id || `session-${Date.now()}`);
    const configOptions = (
      Array.isArray(result.configOptions) ? result.configOptions : []
    ) as AcpConfigOption[];
    const modesObj = result.modes as
      | {
          currentModeId?: string;
          availableModes?: { id: string; name: string; description?: string }[];
        }
      | undefined;
    const availableModes = modesObj?.availableModes || [];
    const currentModeId = modesObj?.currentModeId;
    const info: AcpSessionInfo = { sessionId, configOptions, currentModeId, availableModes };
    const entry: TrackSessionEntry = { sessionId, info };
    this.sessionsByTrack.set(trackId, entry);
    this.trackBySessionId.set(sessionId, trackId);
    this.lastKnownSessionInfo = info;
    return entry;
  }

  handleConfigOptionUpdate(sessionId: string, configOptions: AcpConfigOption[]): void {
    const trackId = sessionId ? this.trackBySessionId.get(sessionId) : undefined;
    const callbacks = this.resolveCallbacks(sessionId);
    if (trackId) {
      const entry = this.sessionsByTrack.get(trackId);
      if (entry) {
        entry.info = { ...entry.info, configOptions };
        this.lastKnownSessionInfo = entry.info;
        callbacks?.onSession?.(entry.info);
      }
    } else if (this.lastKnownSessionInfo) {
      this.lastKnownSessionInfo = { ...this.lastKnownSessionInfo, configOptions };
      callbacks?.onSession?.(this.lastKnownSessionInfo);
    }
  }

  handleCurrentModeUpdate(sessionId: string, currentModeId: string): void {
    const trackId = sessionId ? this.trackBySessionId.get(sessionId) : undefined;
    if (!trackId) return;
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry) return;
    entry.info = { ...entry.info, currentModeId };
    this.lastKnownSessionInfo = entry.info;
    this.resolveCallbacks(sessionId)?.onSession?.(entry.info);
  }

  async applyConfigOption(
    sessionId: string,
    configId: string,
    value: string,
    request: SessionRequest,
  ): Promise<boolean> {
    try {
      const res = await request("session/set_config_option", { sessionId, configId, value }, 15_000);
      return !res.error;
    } catch {
      return false;
    }
  }

  async applyMode(
    trackId: string,
    sessionId: string,
    sessionMode: AcpSessionMode,
    request: SessionRequest,
  ): Promise<void> {
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry) return;
    const { configOptions, availableModes, currentModeId } = entry.info;

    if (availableModes.length > 0) {
      const targetModeId = findModeId(sessionMode, availableModes);
      if (targetModeId && targetModeId !== currentModeId) {
        try {
          const modeRes = await request(
            "session/set_mode",
            { sessionId, modeId: targetModeId },
            15_000,
          );
          if (modeRes.error) throw new Error(modeRes.error.message);
          entry.info = { ...entry.info, currentModeId: targetModeId };
        } catch {
          const modeConfig = configOptions.find((c) => c.id === "mode" || c.category === "mode");
          const matchingVal = modeConfig?.options
            ? findModeConfigValue(sessionMode, modeConfig.options)
            : undefined;
          if (modeConfig && matchingVal) {
            await this.applyConfigOption(sessionId, modeConfig.id, matchingVal, request);
          }
        }
      }
    } else {
      const modeConfig = configOptions.find((c) => c.id === "mode" || c.category === "mode");
      const matchingVal = modeConfig?.options
        ? findModeConfigValue(sessionMode, modeConfig.options)
        : undefined;
      if (modeConfig && matchingVal && modeConfig.currentValue !== matchingVal) {
        await this.applyConfigOption(sessionId, modeConfig.id, matchingVal, request);
      }
    }
  }

  async applyAcceptEditsPermissions(sessionId: string, request: SessionRequest): Promise<void> {
    const info = this.getInfoForSession(sessionId);
    if (!info) return;
    const permissions = info.configOptions.find((c) => c.category === "permissions");
    const assisted = permissions?.options?.find((o) => /auto|allow/i.test(o.value));
    if (permissions && permissions.currentValue === "off" && assisted) {
      await this.applyConfigOption(sessionId, permissions.id, assisted.value, request);
    }
  }

  async applyModel(
    sessionId: string,
    model: string | undefined,
    request: SessionRequest,
    alwaysSetModel?: boolean,
  ): Promise<void> {
    if (!model || model === "auto") return;
    const info = this.getInfoForSession(sessionId);
    const configOptions = info?.configOptions ?? [];
    const modelConfig = configOptions.find((c) => c.id === "model" || c.category === "model");
    const needsApply = alwaysSetModel || !modelConfig || modelConfig.currentValue !== model;
    if (!needsApply) return;
    const ok = modelConfig
      ? await this.applyConfigOption(sessionId, modelConfig.id, model, request)
      : false;
    if (!ok) {
      try {
        await request("session/set_model", { sessionId, modelId: model }, 15_000);
      } catch {
        // Model switching is best-effort.
      }
    }
  }

  async applyEffort(
    sessionId: string,
    effort: string | undefined,
    request: SessionRequest,
  ): Promise<void> {
    if (!effort || effort === "default") return;
    const info = this.getInfoForSession(sessionId);
    const configOptions = info?.configOptions ?? [];
    const effortConfig = configOptions.find(
      (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
    );
    if (effortConfig && effortConfig.currentValue !== effort) {
      await this.applyConfigOption(sessionId, effortConfig.id, effort, request);
    }
  }

  resetTrack(trackId: string): void {
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry) return;
    this.trackBySessionId.delete(entry.sessionId);
    this.primedContextBySession.delete(entry.sessionId);
    this.sessionsByTrack.delete(trackId);
  }

  resetAll(): void {
    this.sessionsByTrack.clear();
    this.trackBySessionId.clear();
    this.primedContextBySession.clear();
    this.lastKnownSessionInfo = null;
  }

  sessionIds(): string[] {
    return Array.from(this.trackBySessionId.keys());
  }
}
