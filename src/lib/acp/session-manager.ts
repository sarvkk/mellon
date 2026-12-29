import { AcpRpcError } from "./errors";
import { effortConfigFor } from "./protocol";
import { type SessionContext } from "./tutor-context";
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

function pickSessionModeValue<T extends { name: string }>(
  sessionMode: AcpSessionMode,
  items: T[],
  read: (item: T) => string,
): string | undefined {
  const pick = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const found = items.find((item) => pattern.test(read(item)) || pattern.test(item.name));
      if (found) return read(found);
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

export function findModeId(
  sessionMode: AcpSessionMode,
  modes: { id: string; name: string }[],
): string | undefined {
  return pickSessionModeValue(sessionMode, modes, (mode) => mode.id);
}

export function findModeConfigValue(
  sessionMode: AcpSessionMode,
  options: { value: string; name: string }[],
): string | undefined {
  return pickSessionModeValue(sessionMode, options, (option) => option.value);
}

export function isModelConfigOption(option: AcpConfigOption): boolean {
  return option.id === "model" || option.category === "model";
}

export class AcpSessionManager {
  private readonly sessionsByTrack = new Map<string, TrackSessionEntry>();
  private readonly trackBySessionId = new Map<string, string>();
  private readonly primedContextBySession = new Map<string, SessionContext>();
  private readonly activeCallbacks = new Map<string, LiveAcpCallbacks>();
  private readonly appliedModelBySession = new Map<string, string>();
  private setConfigOptionUnsupported = false;
  private lastKnownSessionInfo: AcpSessionInfo | null = null;

  getSessionForTrack(trackId: string): TrackSessionEntry | undefined {
    return this.sessionsByTrack.get(trackId);
  }

  getInfoForSession(sessionId: string): AcpSessionInfo | undefined {
    const trackId = this.trackBySessionId.get(sessionId);
    return trackId ? this.sessionsByTrack.get(trackId)?.info : undefined;
  }

  resolveCallbacks(sessionId: string): LiveAcpCallbacks | undefined {
    return sessionId ? this.activeCallbacks.get(sessionId) : undefined;
  }

  setActiveCallbacks(sessionId: string, callbacks: LiveAcpCallbacks): void {
    this.activeCallbacks.set(sessionId, callbacks);
  }

  removeActiveCallbacks(sessionId: string): void {
    this.activeCallbacks.delete(sessionId);
  }

  getContext(sessionId: string) {
    return this.primedContextBySession.get(sessionId);
  }

  markPrimed(sessionId: string, contextKey: SessionContext): void {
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
    this.appliedModelBySession.delete(sessionId);
    this.lastKnownSessionInfo = info;
    return entry;
  }

  handleConfigOptionUpdate(sessionId: string, configOptions: AcpConfigOption[]): void {
    const appliedModel = sessionId ? this.appliedModelBySession.get(sessionId) : undefined;
    if (appliedModel !== undefined) {
      const modelOption = configOptions.find(isModelConfigOption);
      if (modelOption && modelOption.currentValue !== appliedModel) {
        this.appliedModelBySession.delete(sessionId);
      }
    }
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
    if (this.setConfigOptionUnsupported) return false;
    try {
      const before = this.getInfoForSession(sessionId);
      const res = await request("session/set_config_option", { sessionId, configId, value }, 15_000);
      if (res.error) {
        if (res.error.code === -32601) this.setConfigOptionUnsupported = true;
        return false;
      }
      // Respect any provider notification received while the RPC was in flight.
      if (before && this.getInfoForSession(sessionId) === before) {
        this.handleConfigOptionUpdate(sessionId, before.configOptions.map(option =>
          option.id === configId ? {...option, currentValue: value} : option));
      }
      return true;
    } catch (err) {
      if (err instanceof AcpRpcError && err.code === -32601) {
        this.setConfigOptionUnsupported = true;
      }
      return false;
    }
  }

  async applyMode(
    trackId: string,
    sessionId: string,
    sessionMode: AcpSessionMode,
    request: SessionRequest,
    tutor = false,
  ): Promise<void> {
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry) return;
    const { configOptions, availableModes, currentModeId } = entry.info;

    const modeConfig = configOptions.find(c => c.id === "mode" || c.category === "mode");
    const configValues = modeConfig?.options ?? [];
    const tutorMode = tutor && availableModes.some(m => m.id === "tutor");
    const tutorConfig = tutor && configValues.some(o => o.value === "tutor");
    const target = tutorMode ? "tutor" : tutorConfig ? undefined : findModeId(sessionMode, availableModes);
    if (target) {
      if (target === currentModeId) return;
      try {
        const response = await request("session/set_mode", {sessionId, modeId: target}, 15_000);
        if (!response.error) {
          entry.info = {...entry.info, currentModeId: target};
          return;
        }
      } catch {
        // Older ACP implementations expose mode only as a config option.
      }
    }
    const value = tutorConfig ? "tutor" : tutorMode ? undefined : findModeConfigValue(sessionMode, configValues);
    if (!modeConfig || !value) return;
    if (modeConfig.currentValue === value || await this.applyConfigOption(sessionId, modeConfig.id, value, request)) {
      if (target) entry.info = {...entry.info, currentModeId: target};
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
    if (this.appliedModelBySession.get(sessionId) === model) return;
    const info = this.getInfoForSession(sessionId);
    const configOptions = info?.configOptions ?? [];
    const modelConfig = configOptions.find(isModelConfigOption);
    const needsApply = alwaysSetModel || !modelConfig || modelConfig.currentValue !== model;
    if (!needsApply) return;
    const ok = modelConfig && !this.setConfigOptionUnsupported
      ? await this.applyConfigOption(sessionId, modelConfig.id, model, request)
      : false;
    if (ok) {
      const after = this.getInfoForSession(sessionId);
      const updatedModel = after?.configOptions.find(isModelConfigOption);
      if (!after || after === info || !updatedModel || updatedModel.currentValue === model) {
        this.appliedModelBySession.set(sessionId, model);
      }
      return;
    }
    try {
      const result = await request("session/set_model", { sessionId, modelId: model }, 15_000);
      if (!result.error) {
        this.appliedModelBySession.set(sessionId, model);
        if (info && this.getInfoForSession(sessionId) === info) {
          this.handleConfigOptionUpdate(sessionId, [...configOptions.filter(c => c !== modelConfig),
            { ...(modelConfig ?? {id:"model",name:"Model",type:"select"}), currentValue:model }]);
        }
      }
    } catch {
      // Model switching is best-effort.
    }
  }

  async applyEffort(
    sessionId: string,
    effort: string | undefined,
    request: SessionRequest,
  ): Promise<void> {
    if (!effort || effort === "default") return;
    const info = this.getInfoForSession(sessionId);
    const effortConfig = effortConfigFor(info);
    if (effortConfig && effortConfig.currentValue !== effort) {
      await this.applyConfigOption(sessionId, effortConfig.id, effort, request);
    }
  }

  resetTrack(trackId: string): void {
    const entry = this.sessionsByTrack.get(trackId);
    if (!entry) return;
    this.activeCallbacks.delete(entry.sessionId);
    this.trackBySessionId.delete(entry.sessionId);
    this.primedContextBySession.delete(entry.sessionId);
    this.appliedModelBySession.delete(entry.sessionId);
    this.sessionsByTrack.delete(trackId);
  }

  resetAll(): void {
    this.activeCallbacks.clear();
    this.sessionsByTrack.clear();
    this.trackBySessionId.clear();
    this.primedContextBySession.clear();
    this.appliedModelBySession.clear();
    this.setConfigOptionUnsupported = false;
    this.lastKnownSessionInfo = null;
  }

  sessionIds(): string[] {
    return Array.from(this.trackBySessionId.keys());
  }
}
