import {
  normalizeAcpAgentId,
  type AcpAgentId,
  type AcpSessionInfo,
  type HarnessTurn,
} from "@/lib/acp/protocol";
import type { StreamRequest, WorkspaceSnapshotPayload } from "@/lib/wire";
import { hydratePreferencesFromWorkspace } from "@/lib/preferences-sync";
import {
  hasWorkspaceContent,
  normalizeWorkspaceSnapshot,
  reduceTurnEvent,
  resetTurnForReplay,
  trimTurnForPersistence,
} from "./reconcile";
import {
  TransportRpcError,
  type ClientRuntimeHooks,
  type ClientTransport,
  type RuntimePermissionRequest,
  type RuntimeState,
  type TurnExecutionContext,
  type TurnStreamHandle,
  type TurnSummary,
} from "./types";

type Updater<T> = T | ((prev: T) => T);

function resolveUpdater<T>(prev: T, value: Updater<T>): T {
  return typeof value === "function" ? (value as (p: T) => T)(prev) : value;
}

const INITIAL_STATE: RuntimeState = {
  sessions: [],
  turnsByTrack: {},
  turnCountsByTrack: {},
  loadingTrackIds: {},
  drafts: [],
  draftsByTrack: {},
  activeSessionId: "",
  selectedModels: {},
  selectedEfforts: {},
  showCalibration: true,
  pendingPermissions: {},
  serverHydrated: false,
};

interface ActiveTurnEntry {
  trackId: string;
  turnId: string;
  agentId: AcpAgentId;
  cwd?: string;
  cancelled: boolean;
  lastSeq: number;
  close: (() => void) | null;
}

export interface DraftPayload {
  drafts: RuntimeState["drafts"];
  draftsByTrack: Record<string, string>;
  composerDraft: string;
}

function draftSignature(
  payload: Pick<WorkspaceSnapshotPayload, "drafts" | "draftsByTrack" | "composerDraft">,
): string {
  const sortedDraftsByTrack: Record<string, string> = {};
  if (payload.draftsByTrack) {
    for (const key of Object.keys(payload.draftsByTrack).sort()) {
      sortedDraftsByTrack[key] = payload.draftsByTrack[key];
    }
  }
  return JSON.stringify({
    drafts: payload.drafts ?? [],
    draftsByTrack: sortedDraftsByTrack,
    composerDraft: payload.composerDraft ?? "",
  });
}

function metadataSignature(snapshot: WorkspaceSnapshotPayload): string {
  return JSON.stringify([
    snapshot.activeSessionId,
    snapshot.selectedModels,
    snapshot.selectedEfforts,
    snapshot.showCalibration,
  ]);
}

function workspaceSignature(
  sessions: WorkspaceSnapshotPayload["sessions"] | undefined,
  turnsByTrack: WorkspaceSnapshotPayload["turnsByTrack"] | undefined,
): string {
  const sortedTurns: Record<string, unknown> = {};
  if (turnsByTrack) {
    for (const key of Object.keys(turnsByTrack).sort()) {
      sortedTurns[key] = turnsByTrack[key];
    }
  }
  return JSON.stringify({
    sessions: sessions ?? [],
    turnsByTrack: sortedTurns,
  });
}

/**
 * Framework-agnostic client store: owns workspace state, transport calls,
 * turn stream reconciliation/resume, and debounced persistence. React (or any
 * other UI) only subscribes to state and invokes actions.
 */
export class ClientRuntime {
  private readonly transport: ClientTransport;
  private hooks: ClientRuntimeHooks = {};
  private state: RuntimeState = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private workspaceRevision: string | null = null;
  private draftRevision: string | null = null;
  private contentGen = 0;
  private savedContentGen = 0;
  private pendingMigrationDrafts = false;
  private workspaceWrites = Promise.resolve();
  private draftWrites = Promise.resolve();
  private draftSavesInFlight = 0;
  private lastDraftPayload: DraftPayload | null = null;
  private lastSavedDraftSig: string | null = null;
  private lastSavedMetadataSig: string | null = null;
  private lastSavedWorkspaceSig: string | null = null;
  private hydrateStarted = false;
  private disposed = false;
  private lazyHydrationEnabled = false;
  private loadedTrackIds = new Set<string>();
  private readonly inflightTrackLoads = new Map<string, Promise<HarnessTurn[]>>();
  private readonly activeTurns = new Map<string, ActiveTurnEntry>();

  constructor(transport: ClientTransport) {
    this.transport = transport;
  }

  setHooks(hooks: ClientRuntimeHooks): void {
    this.hooks = hooks;
  }

  getState = (): RuntimeState => this.state;
  getInitialState = (): RuntimeState => INITIAL_STATE;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch {
      }
    }
  }

  private setState(
    partial: Partial<RuntimeState> | ((state: RuntimeState) => Partial<RuntimeState>),
    options?: { persist?: boolean },
  ): void {
    const patch = typeof partial === "function" ? partial(this.state) : partial;
    const next = { ...this.state, ...patch };
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof RuntimeState>) {
      if (next[key] !== this.state[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    const contentChanged =
      next.sessions !== this.state.sessions ||
      next.turnsByTrack !== this.state.turnsByTrack;
    if (next.turnsByTrack !== this.state.turnsByTrack && options?.persist !== false) {
      let countsChanged = false;
      const nextCounts = { ...next.turnCountsByTrack };
      for (const [trackId, list] of Object.entries(next.turnsByTrack)) {
        this.loadedTrackIds.add(trackId);
        if (nextCounts[trackId] !== list.length) {
          nextCounts[trackId] = list.length;
          countsChanged = true;
        }
      }
      for (const trackId of Object.keys(this.state.turnsByTrack)) {
        if (!(trackId in next.turnsByTrack)) {
          this.loadedTrackIds.delete(trackId);
          if (trackId in nextCounts) {
            delete nextCounts[trackId];
            countsChanged = true;
          }
        }
      }
      if (countsChanged) {
        next.turnCountsByTrack = nextCounts;
      }
    }
    this.state = next;
    if (contentChanged && options?.persist !== false) {
      this.contentGen += 1;
    }
    this.emit();
    if (options?.persist !== false) this.scheduleWorkspaceSave();
  }

  setField<K extends keyof RuntimeState>(
    key: K,
    value: Updater<RuntimeState[K]>,
  ): void {
    const current = this.state[key];
    const next = resolveUpdater(current, value);
    if (next === current) return;
    const persist =
      key !== "pendingPermissions" &&
      key !== "serverHydrated" &&
      key !== "turnCountsByTrack" &&
      key !== "loadingTrackIds" &&
      key !== "drafts" &&
      key !== "draftsByTrack";
    this.setState({ [key]: next } as Partial<RuntimeState>, { persist });
    if (key === "activeSessionId") {
      const nextId = this.state.activeSessionId;
      if (nextId && this.state.serverHydrated && !this.isTrackLoaded(nextId)) {
        void this.ensureTrackLoaded(nextId);
      }
    }
  }

  setSessions = (value: Updater<RuntimeState["sessions"]>): void =>
    this.setField("sessions", value);
  setTurnsByTrack = (value: Updater<RuntimeState["turnsByTrack"]>): void =>
    this.setField("turnsByTrack", value);
  setDrafts = (value: Updater<RuntimeState["drafts"]>): void => this.setField("drafts", value);
  setDraftsByTrack = (value: Updater<RuntimeState["draftsByTrack"]>): void =>
    this.setField("draftsByTrack", value);
  setActiveSessionId = (value: Updater<RuntimeState["activeSessionId"]>): void =>
    this.setField("activeSessionId", value);
  setSelectedModels = (value: Updater<RuntimeState["selectedModels"]>): void =>
    this.setField("selectedModels", value);
  setSelectedEfforts = (value: Updater<RuntimeState["selectedEfforts"]>): void =>
    this.setField("selectedEfforts", value);
  setShowCalibration = (value: Updater<RuntimeState["showCalibration"]>): void =>
    this.setField("showCalibration", value);
  setPendingPermissions = (value: Updater<RuntimeState["pendingPermissions"]>): void =>
    this.setField("pendingPermissions", value);

  updateTrackTurns(
    trackId: string,
    updater: (prev: HarnessTurn[]) => HarnessTurn[],
  ): void {
    if (!this.inflightTrackLoads.has(trackId)) {
      this.loadedTrackIds.add(trackId);
    }
    this.setTurnsByTrack((prev) => {
      const prevList = prev[trackId] ?? [];
      const nextList = updater(prevList);
      if (nextList === prevList) return prev;
      return { ...prev, [trackId]: nextList };
    });
  }

  isTrackLoaded(trackId: string): boolean {
    if (!trackId) return true;
    if (!this.lazyHydrationEnabled) return true;
    return (
      this.loadedTrackIds.has(trackId) ||
      Object.prototype.hasOwnProperty.call(this.state.turnsByTrack, trackId)
    );
  }

  ensureTrackLoaded(trackId: string): Promise<HarnessTurn[]> {
    if (!trackId || this.isTrackLoaded(trackId) || !this.transport.loadTrackTurns) {
      return Promise.resolve(this.state.turnsByTrack[trackId] ?? []);
    }
    const inflight = this.inflightTrackLoads.get(trackId);
    if (inflight) return inflight;

    const loadTrackTurns = this.transport.loadTrackTurns.bind(this.transport);
    this.setState(
      (prev) =>
        prev.loadingTrackIds[trackId]
          ? {}
          : { loadingTrackIds: { ...prev.loadingTrackIds, [trackId]: true } },
      { persist: false },
    );

    const promise = loadTrackTurns(trackId)
      .then((rawTurns) => {
        if (this.disposed) return [];
        if (!this.state.sessions.some((s) => s.id === trackId)) {
          this.setState(
            (prev) => {
              if (!(trackId in prev.loadingTrackIds)) return {};
              const nextLoading = { ...prev.loadingTrackIds };
              delete nextLoading[trackId];
              return { loadingTrackIds: nextLoading };
            },
            { persist: false },
          );
          return [];
        }
        const normalized: HarnessTurn[] = (Array.isArray(rawTurns) ? rawTurns : []).map((t) => ({
          ...t,
          agentId: normalizeAcpAgentId(t?.agentId),
        }));
        const existingLocal = this.state.turnsByTrack[trackId] ?? [];
        const fetchedIds = new Set(normalized.map((t) => t.id));
        const merged = [
          ...normalized,
          ...existingLocal.filter((t) => !fetchedIds.has(t.id)),
        ];
        this.loadedTrackIds.add(trackId);
        this.setState(
          (prev) => {
            const nextLoading = { ...prev.loadingTrackIds };
            delete nextLoading[trackId];
            if (!prev.sessions.some((s) => s.id === trackId)) {
              return { loadingTrackIds: nextLoading };
            }
            return {
              turnsByTrack: { ...prev.turnsByTrack, [trackId]: merged },
              turnCountsByTrack: { ...prev.turnCountsByTrack, [trackId]: merged.length },
              loadingTrackIds: nextLoading,
            };
          },
          { persist: false },
        );
        if (this.contentGen === this.savedContentGen && this.lastSavedWorkspaceSig !== null) {
          const payload = this.buildPersistencePayload();
          this.lastSavedWorkspaceSig = workspaceSignature(payload.sessions, payload.turnsByTrack);
        }
        return merged;
      })
      .catch((err: unknown) => {
        if (!this.disposed) {
          this.setState(
            (prev) => {
              if (!(trackId in prev.loadingTrackIds)) return {};
              const nextLoading = { ...prev.loadingTrackIds };
              delete nextLoading[trackId];
              return { loadingTrackIds: nextLoading };
            },
            { persist: false },
          );
          const message = err instanceof Error ? err.message : "Could not load track history.";
          this.hooks.onToast?.(message, "error");
        }
        return this.state.turnsByTrack[trackId] ?? [];
      })
      .finally(() => {
        if (this.inflightTrackLoads.get(trackId) === promise) {
          this.inflightTrackLoads.delete(trackId);
        }
      });

    this.inflightTrackLoads.set(trackId, promise);
    return promise;
  }

  private isAnyStreaming(): boolean {
    return Object.values(this.state.turnsByTrack).some((list) =>
      list.some((t) => t.isStreaming),
    );
  }

  private buildPersistencePayload(options?: { metadataOnly?: boolean }): WorkspaceSnapshotPayload {
    const metadata: WorkspaceSnapshotPayload = {
      activeSessionId: this.state.activeSessionId,
      selectedModels: this.state.selectedModels as Record<string, string>,
      selectedEfforts: this.state.selectedEfforts as Record<string, string>,
      showCalibration: this.state.showCalibration,
    };
    if (options?.metadataOnly) return metadata;
    const trimmedTurns: Record<string, HarnessTurn[]> = {};
    for (const [trackId, list] of Object.entries(this.state.turnsByTrack)) {
      if (this.lazyHydrationEnabled && !this.loadedTrackIds.has(trackId)) continue;
      trimmedTurns[trackId] = list.map(trimTurnForPersistence);
    }
    return {
      sessions: this.state.sessions as unknown as WorkspaceSnapshotPayload["sessions"],
      turnsByTrack: trimmedTurns as unknown as WorkspaceSnapshotPayload["turnsByTrack"],
      ...metadata,
    };
  }

  private scheduleWorkspaceSave(): void {
    if (!this.state.serverHydrated || this.disposed) return;
    const streaming = this.isAnyStreaming();
    if (streaming) {
      // TurnJournal already durably records streaming output on disk; keep SQLite
      // snapshots throttled so streaming never stalls on full-workspace saves.
      if (this.saveTimer !== null) return;
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        void this.flushWorkspaceSave();
      }, 2500);
      return;
    }
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushWorkspaceSave();
    }, 400);
  }

  async retrySave(scope: "workspace" | "draft"): Promise<{ ok: boolean; message?: string }> {
    if (!this.state.serverHydrated || this.disposed) {
      return { ok: false, message: "Workspace is still loading." };
    }
    const runAttempt = async (): Promise<string | null> => {
      if (scope === "draft") {
        if (!this.lastDraftPayload) return null;
        if (this.draftTimer !== null) {
          clearTimeout(this.draftTimer);
          this.draftTimer = null;
        }
        return this.enqueueSave("draft", () => this.lastDraftPayload as unknown as WorkspaceSnapshotPayload);
      }
      return this.flushWorkspaceSave();
    };

    const firstFailure = await runAttempt();
    if (!firstFailure) {
      return { ok: true, message: "Saved changes." };
    }
    if (!/another window|conflict/i.test(firstFailure)) {
      return { ok: false, message: firstFailure };
    }

    // Only on an actual revision conflict: reload and auto-recover if the affected scope is disjoint.
    try {
      const loaded = await this.transport.loadWorkspace();
      const server = loaded?.workspace;
      if (server) {
        if (scope === "draft") {
          const serverDraftSig = draftSignature(server);
          const serverRev = server.draftRevision ?? null;
          if (serverRev !== this.draftRevision) {
            if (this.lastSavedDraftSig !== null && serverDraftSig === this.lastSavedDraftSig) {
              this.draftRevision = serverRev;
            } else if (this.lastDraftPayload && serverDraftSig === draftSignature(this.lastDraftPayload)) {
              this.draftRevision = serverRev;
              this.lastSavedDraftSig = serverDraftSig;
              this.hooks.onSaveStatus?.("draft", null);
              return { ok: true, message: "Drafts are already up to date." };
            } else {
              const msg =
                "Drafts were also changed in another window. Copy or download unsaved work, or reload to keep the newer version.";
              this.hooks.onSaveStatus?.("draft", msg);
              return { ok: false, message: msg };
            }
          }
        } else {
          const serverRev = server.revision ?? null;
          const serverTurnsForSig =
            this.lazyHydrationEnabled && server.turnsByTrack
              ? Object.fromEntries(
                  Object.entries(server.turnsByTrack).filter(([trackId]) =>
                    this.loadedTrackIds.has(trackId),
                  ),
                )
              : server.turnsByTrack;
          const serverWorkspaceSig = workspaceSignature(server.sessions, serverTurnsForSig);
          if (serverRev !== this.workspaceRevision) {
            if (serverWorkspaceSig === this.lastSavedWorkspaceSig &&
                metadataSignature(server) === this.lastSavedMetadataSig) {
              this.workspaceRevision = serverRev;
            } else {
              const msg =
                "Tracks, turns, or settings were also changed in another window. Copy or download unsaved work, or reload to keep the newer version.";
              this.hooks.onSaveStatus?.("workspace", msg);
              return { ok: false, message: msg };
            }
          }
        }
        const secondFailure = await runAttempt();
        return secondFailure
          ? { ok: false, message: secondFailure }
          : { ok: true, message: "Saved changes." };
      }
    } catch {
      // Keep original conflict error if reload fails.
    }
    return { ok: false, message: firstFailure };
  }

  recoverySnapshot(): WorkspaceSnapshotPayload {
    return { ...this.buildPersistencePayload(), ...this.lastDraftPayload };
  }

  private enqueueSave(
    scope: "workspace" | "draft",
    snapshot: (metadataOnly: boolean) => WorkspaceSnapshotPayload,
  ): Promise<string | null> {
    const drafts = scope === "draft";
    const queue = drafts ? this.draftWrites : this.workspaceWrites;
    if (drafts) this.draftSavesInFlight += 1;
    const next: Promise<string | null> = queue.then(async (): Promise<string | null> => {
      const gen = this.contentGen;
      const includeMigrationDrafts = !drafts && this.pendingMigrationDrafts && this.lastDraftPayload !== null;
      const metadataOnly = !drafts && !this.pendingMigrationDrafts && gen === this.savedContentGen;
      const basePayload = snapshot(metadataOnly);
      const hasDraftFields =
        basePayload.drafts !== undefined ||
        basePayload.draftsByTrack !== undefined ||
        basePayload.composerDraft !== undefined;
      const payload =
        includeMigrationDrafts && !hasDraftFields
          ? { ...basePayload, ...this.lastDraftPayload }
          : basePayload;
      const result = await this.transport.saveWorkspace({
        ...payload,
        expectedRevision: drafts ? this.draftRevision : this.workspaceRevision,
      });
      if (!result) throw new Error("Workspace save failed.");
      const savedDraftFields =
        payload.drafts !== undefined ||
        payload.draftsByTrack !== undefined ||
        payload.composerDraft !== undefined;
      if (result.revision) {
        if (drafts) this.draftRevision = result.revision;
        else {
          this.workspaceRevision = result.revision;
          if (savedDraftFields) this.draftRevision = result.revision;
        }
      }
      if (!drafts && gen > this.savedContentGen) {
        this.savedContentGen = gen;
      }
      if (!drafts) this.lastSavedMetadataSig = metadataSignature(payload);
      if (!drafts && payload.sessions !== undefined) {
        this.lastSavedWorkspaceSig = workspaceSignature(payload.sessions, payload.turnsByTrack);
      }
      if (drafts || savedDraftFields) {
        this.lastSavedDraftSig = draftSignature(payload);
        if (!drafts && savedDraftFields) this.pendingMigrationDrafts = false;
      }
      this.hooks.onSaveStatus?.(scope, null);
      return null;
    }).catch((error: unknown): string => {
      const message = error instanceof Error ? error.message : "Could not save changes.";
      if (this.hooks.onSaveStatus) this.hooks.onSaveStatus(scope, message);
      else this.hooks.onToast?.(message, "error");
      return message;
    }).finally(() => {
      if (drafts) this.draftSavesInFlight -= 1;
    });
    const settled = next.then(() => undefined);
    if (drafts) this.draftWrites = settled;
    else this.workspaceWrites = settled;
    return next;
  }

  private async flushWorkspaceSave(): Promise<string | null> {
    if (!this.state.serverHydrated) return null;
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    return this.enqueueSave("workspace", (metadataOnly) =>
      this.buildPersistencePayload({ metadataOnly }),
    );
  }

  saveDraftsNow(payload: DraftPayload): void {
    if (this.disposed) return;
    this.lastDraftPayload = payload;
    if (this.draftTimer !== null) clearTimeout(this.draftTimer);
    this.draftTimer = null;
    if (this.draftSavesInFlight === 0 && draftSignature(payload) === this.lastSavedDraftSig) {
      return;
    }
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      if (!this.state.serverHydrated) return;
      void this.enqueueSave("draft", () => payload as unknown as WorkspaceSnapshotPayload);
    }, 250);
  }

  flushDraftsBeacon(): void {
    if (!this.lastDraftPayload || !this.state.serverHydrated) return;
    this.transport.flushWorkspaceBeacon(
      { ...this.lastDraftPayload, expectedRevision: this.draftRevision } as unknown as WorkspaceSnapshotPayload,
    );
  }

  async hydrate(): Promise<void> {
    if (this.hydrateStarted) return;
    this.hydrateStarted = true;
    try {
      const loaded = await this.transport.loadWorkspace(
        this.transport.loadTrackTurns ? { lazyTurns: true } : undefined,
      );
      const server = loaded?.workspace ?? {};
      hydratePreferencesFromWorkspace(server.preferences);
      this.workspaceRevision = server.revision ?? null;
      this.draftRevision = server.draftRevision ?? null;
      // Project imports populate rows before the first browser save. A revision
      // distinguishes a deliberately emptied workspace from a fresh database.
      const drafts = this.lastDraftPayload ?? {
        drafts: this.state.drafts,
        draftsByTrack: this.state.draftsByTrack,
        composerDraft: "",
      };
      const migrate = !server.revision && !server.draftRevision &&
        hasWorkspaceContent({ ...this.state, ...drafts });
      let snapshot = server;
      if (migrate) {
        const local = this.buildPersistencePayload();
        const projectIds = new Set(server.sessions?.map(session => session.id));
        const savedDraftIds = new Set(normalizeWorkspaceSnapshot(server).drafts.map(draft => draft.id));
        const turnsByTrack = { ...server.turnsByTrack };
        for (const [trackId, turns] of Object.entries(local.turnsByTrack ?? {})) {
          const imported = turnsByTrack[trackId] ?? [];
          const ids = new Set(imported.map(turn => turn.id));
          turnsByTrack[trackId] = [...imported, ...turns.filter(turn => !ids.has(turn.id))];
        }
        snapshot = {
          ...server,
          ...local,
          sessions: [...(server.sessions ?? []), ...(local.sessions ?? []).filter(s => !projectIds.has(s.id))],
          turnsByTrack,
          drafts: [...(server.drafts ?? []), ...drafts.drafts.filter(d => !savedDraftIds.has(d.id))],
          draftsByTrack: { ...drafts.draftsByTrack, ...server.draftsByTrack },
          composerDraft: server.composerDraft || drafts.composerDraft,
          activeSessionId: server.activeSessionId || local.activeSessionId,
        };
      }
      if (loaded || migrate) {
        const { composerDraft, ...state } = normalizeWorkspaceSnapshot(snapshot);
        const serverHasLazyMarker = !migrate && Array.isArray(server.loadedTrackIds);
        this.lazyHydrationEnabled = serverHasLazyMarker;
        if (serverHasLazyMarker) {
          this.loadedTrackIds = new Set([
            ...(server.loadedTrackIds ?? []),
            ...Object.keys(state.turnsByTrack),
          ]);
        } else {
          this.loadedTrackIds = new Set([
            ...state.sessions.map((s) => s.id),
            ...Object.keys(state.turnsByTrack),
          ]);
        }
        const turnCountsByTrack: Record<string, number> = {
          ...server.turnCountsByTrack,
        };
        for (const [trackId, list] of Object.entries(state.turnsByTrack)) {
          turnCountsByTrack[trackId] = list.length;
        }
        this.setState(
          { ...state, turnCountsByTrack, loadingTrackIds: {} },
          { persist: false },
        );
        if (migrate) {
          // Ensure a failed migration save keeps content and drafts dirty so a
          // later retry or metadata-only mutation cannot stamp revision and drop
          // migrated data.
          this.contentGen += 1;
          this.pendingMigrationDrafts = true;
        } else if (server.revision) {
          this.savedContentGen = this.contentGen;
        }
        // Discard the pre-hydration timer and beacon carrying stale browser data.
        if (this.draftTimer !== null) clearTimeout(this.draftTimer);
        this.draftTimer = null;
        this.lastDraftPayload = { drafts: state.drafts, draftsByTrack: state.draftsByTrack, composerDraft };
        if (!migrate) {
          this.lastSavedDraftSig = draftSignature(this.lastDraftPayload);
          this.lastSavedMetadataSig = metadataSignature(server);
          this.lastSavedWorkspaceSig = workspaceSignature(server.sessions, server.turnsByTrack);
        }
        this.hooks.onWorkspaceHydrated?.(snapshot);
        if (migrate) await this.enqueueSave("workspace", () => snapshot);
      }
    } catch (err) {
      this.hydrateStarted = false;
      const message = err instanceof Error ? err.message : "Could not open workspace.";
      if (this.hooks.onLoadError) this.hooks.onLoadError(message);
      else this.hooks.onToast?.(message, "error");
      return;
    }
    this.hooks.onLoadError?.(null);
    this.setState({ serverHydrated: true }, { persist: false });
    if (this.state.activeSessionId && !this.isTrackLoaded(this.state.activeSessionId)) {
      void this.ensureTrackLoaded(this.state.activeSessionId);
    }
    await this.syncTurns();
  }

  private async syncTurns(): Promise<void> {
    let serverTurns: TurnSummary[];
    try {
      serverTurns = await this.transport.listTurns();
    } catch {
      // Transient fetch failure — keep current local streaming state instead of clearing it.
      return;
    }
    const localTurns = this.state.turnsByTrack;
    const byId = new Map<string, HarnessTurn>();
    for (const list of Object.values(localTurns)) {
      for (const turn of list) byId.set(turn.id, turn);
    }
    const serverIds = new Set(serverTurns.map((s) => s.turnId));
    for (const [trackId, list] of Object.entries(localTurns)) {
      if (list.some((t) => t.isStreaming && !serverIds.has(t.id))) {
        this.updateTrackTurns(trackId, (prev) => {
          let changed = false;
          const next = prev.map((t) => {
            if (t.isStreaming && !serverIds.has(t.id)) {
              changed = true;
              return { ...t, isStreaming: false, incomplete: true };
            }
            return t;
          });
          return changed ? next : prev;
        });
      }
    }
    const tracks = new Map<string, TurnSummary[]>();
    for (const summary of serverTurns) {
      const group = tracks.get(summary.trackId) ?? [];
      group.push(summary);
      tracks.set(summary.trackId, group);
    }
    for (const summaries of tracks.values()) void this.replayTrack(summaries, byId);
  }

  private async replayTrack(summaries: TurnSummary[], byId: Map<string, HarnessTurn>): Promise<void> {
    for (const summary of summaries) {
      if (!this.isTrackLoaded(summary.trackId)) {
        const loadedTurns = await this.ensureTrackLoaded(summary.trackId);
        for (const turn of loadedTurns) byId.set(turn.id, turn);
      }
      const localTurn = byId.get(summary.turnId);
      const shouldResume =
        summary.status === "running" || !localTurn || localTurn.isStreaming === true ||
        (localTurn.streamEndSeq ?? 0) < summary.lastSeq;
      if (!shouldResume) continue;
      if (this.activeTurns.has(summary.trackId)) continue;
      this.ensureSessionForTrack(summary);
      if (!localTurn) {
        const placeholder: HarnessTurn = {
          id: summary.turnId,
          role: "assistant",
          agentId: summary.agentId,
          model: summary.model,
          sessionMode: summary.sessionMode ?? "plan",
          learningMode: summary.learningMode ?? "explain",
          prompt: summary.prompt,
          createdAt: summary.createdAt,
          elapsedSeconds: 0,
          isStreaming: true,
          thinkingSteps: [],
          toolCalls: [],
          answerMarkdown: "",
          sources: [],
          followUps: [],
          contextChunks: [],
          rawWireEvents: [],
        };
        this.updateTrackTurns(summary.trackId, (prev) =>
          prev.some((t) => t.id === summary.turnId) ? prev : [...prev, placeholder],
        );
      }
      await this.resumeSummary(summary);
    }
  }

  private ensureSessionForTrack(summary: TurnSummary): void {
    if (this.state.sessions.some((s) => s.id === summary.trackId)) return;
    const session = {
      id: summary.trackId,
      title: (summary.prompt || "Running turn").slice(0, 48),
      agentId: summary.agentId,
      updatedAt: "Just now",
      projectId: summary.projectId,
    };
    this.setSessions((prev) =>
      prev.some((s) => s.id === summary.trackId) ? prev : [session, ...prev],
    );
  }

  isTrackActive(trackId: string): boolean {
    return this.activeTurns.has(trackId);
  }

  private clearPendingPermissions(turnId: string): void {
    this.setPendingPermissions((prev) => {
      if (!(turnId in prev)) return prev;
      const next = { ...prev };
      delete next[turnId];
      return next;
    });
  }

  private markTurnNotStreaming(trackId: string, turnId: string): void {
    this.updateTrackTurns(trackId, (prev) => {
      let changed = false;
      const next = prev.map((t) => {
        if (t.id === turnId && t.isStreaming) {
          changed = true;
          return { ...t, isStreaming: false, incomplete: true };
        }
        return t;
      });
      return changed ? next : prev;
    });
  }

  private resetTurnForReplayState(trackId: string, turnId: string): void {
    this.updateTrackTurns(trackId, (prev) => {
      let changed = false;
      const next = prev.map((t) => {
        if (t.id !== turnId) return t;
        changed = true;
        return resetTurnForReplay(t);
      });
      return changed ? next : prev;
    });
    this.clearPendingPermissions(turnId);
  }

  private applyTurnFrame(
    ctx: TurnExecutionContext,
    frame: { event: string; data: unknown; seq?: number },
    answerAcc: { text: string },
  ): { done: boolean; error: boolean } {
    const { event: eventName, data } = frame;

    if (eventName === "permission") {
      const perm = data as RuntimePermissionRequest;
      if (perm?.requestId) {
        this.setPendingPermissions((prev) => {
          const existing = prev[ctx.turnId] ?? [];
          if (existing.some((p) => p.requestId === perm.requestId)) return prev;
          return { ...prev, [ctx.turnId]: [...existing, perm] };
        });
      }
      return { done: false, error: false };
    }

    if (eventName === "delta" && typeof (data as { text?: unknown })?.text === "string") {
      answerAcc.text += (data as { text: string }).text;
    }

    if (eventName === "session") {
      const info = data as AcpSessionInfo;
      this.hooks.onAgentSession?.(ctx.agentForTurn, info);
      const modelOption = info.configOptions?.find(
        (c) => c.id === "model" || c.category === "model",
      );
      const currentModel = modelOption?.currentValue;
      if (currentModel && !this.state.selectedModels[ctx.agentForTurn]) {
        this.setSelectedModels((prev) =>
          prev[ctx.agentForTurn] ? prev : { ...prev, [ctx.agentForTurn]: currentModel },
        );
      }
    }

    let done = false;
    let errorMessage: string | undefined;
    this.updateTrackTurns(ctx.trackId, (prev) => {
      const idx = prev.findIndex((t) => t.id === ctx.turnId);
      if (idx < 0) return prev;
      const result = reduceTurnEvent(prev[idx], eventName, data, ctx.agentForTurn);
      if (result.errorMessage) errorMessage = result.errorMessage;
      if (result.done) done = true;
      if (result.turn === prev[idx]) return prev;
      const next = prev.slice();
      next[idx] = (result.done || result.errorMessage) && frame.seq && !(data as { storageFailed?: boolean })?.storageFailed
        ? { ...result.turn, streamEndSeq: frame.seq }
        : result.turn;
      return next;
    });

    if (done && !(data as { cancelled?: boolean })?.cancelled) {
      this.hooks.onAssistantDone?.({
        trackId: ctx.trackId,
        turnId: ctx.turnId,
        mode: ctx.modeToUse,
        answer: answerAcc.text,
      });
    }
    if (errorMessage) {
      this.hooks.onToast?.(errorMessage, "error");
    }
    return { done, error: Boolean(errorMessage) };
  }

  private flushFrameBatch(
    ctx: TurnExecutionContext,
    frames: Array<{ event: string; data: unknown; seq?: number }>,
  ): { done: boolean; errorMessage?: string; lastData?: unknown } {
    let done = false;
    let errorMessage: string | undefined;
    let lastData: unknown;
    this.updateTrackTurns(ctx.trackId, (prev) => {
      const idx = prev.findIndex((t) => t.id === ctx.turnId);
      if (idx < 0) return prev;
      let current = prev[idx];
      let mutated = false;
      for (const frame of frames) {
        const result = reduceTurnEvent(current, frame.event, frame.data, ctx.agentForTurn);
        if (result.errorMessage) errorMessage = result.errorMessage;
        if (result.done) {
          done = true;
          lastData = frame.data;
        }
        if (result.turn !== current) {
          mutated = true;
          current =
            (result.done || result.errorMessage) &&
            frame.seq &&
            !(frame.data as { storageFailed?: boolean })?.storageFailed
              ? { ...result.turn, streamEndSeq: frame.seq }
              : result.turn;
        }
      }
      if (!mutated) return prev;
      const next = prev.slice();
      next[idx] = current;
      return next;
    });
    return { done, errorMessage, lastData };
  }

  private async consumeHandle(
    handle: TurnStreamHandle,
    ctx: TurnExecutionContext,
    entry: ActiveTurnEntry,
    resetForReplay: boolean,
  ): Promise<{ receivedDone: boolean; receivedError: boolean }> {
    if (resetForReplay) {
      entry.lastSeq = 0;
      this.resetTurnForReplayState(ctx.trackId, ctx.turnId);
    }
    const answer = this.state.turnsByTrack[ctx.trackId]?.find((turn) => turn.id === ctx.turnId)?.answerMarkdown;
    const answerAcc = { text: answer ?? "" };
    let receivedDone = false;
    let receivedError = false;
    let sawFirstDelta = answerAcc.text.length > 0;
    const canCoalesce = typeof requestAnimationFrame === "function";
    let pendingFrames: Array<{ event: string; data: unknown; seq?: number }> = [];
    let rafId: number | null = null;

    const flushPending = () => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (pendingFrames.length === 0) return;
      const batch = pendingFrames;
      pendingFrames = [];
      this.flushFrameBatch(ctx, batch);
    };

    const scheduleFlush = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (pendingFrames.length === 0) return;
        const batch = pendingFrames;
        pendingFrames = [];
        this.flushFrameBatch(ctx, batch);
      });
    };

    try {
      for await (const frame of handle.frames) {
        if (entry.cancelled) break;
        if (frame.seq !== undefined) {
          if (frame.seq <= entry.lastSeq) continue;
          entry.lastSeq = frame.seq;
        }

        const isCoalesceable =
          canCoalesce &&
          (frame.event === "delta" || frame.event === "thinking" || frame.event === "wire");

        if (isCoalesceable) {
          if (frame.event === "delta" && typeof (frame.data as { text?: unknown })?.text === "string") {
            answerAcc.text += (frame.data as { text: string }).text;
          }
          pendingFrames.push(frame);
          // Flush the very first text delta immediately for zero added TTFT,
          // then coalesce subsequent rapid tokens to one React update per frame.
          if (frame.event === "delta" && !sawFirstDelta) {
            sawFirstDelta = true;
            flushPending();
          } else {
            scheduleFlush();
          }
          continue;
        }

        flushPending();
        const result = this.applyTurnFrame(ctx, frame, answerAcc);
        if (result.done) receivedDone = true;
        if (result.error) receivedError = true;
        if (receivedDone || receivedError) {
          handle.close();
          break;
        }
      }
      flushPending();
    } catch (err) {
      flushPending();
      if (entry.cancelled) {
        return { receivedDone, receivedError };
      }
      throw err;
    }
    return { receivedDone, receivedError };
  }

  private async driveTurn(
    entry: ActiveTurnEntry,
    ctx: TurnExecutionContext,
    options: { params?: StreamRequest; mode: "start" | "resume"; maxAttempts?: number },
  ): Promise<void> {
    const maxAttempts = options.maxAttempts ?? 3;
    let receivedDone = false;
    let receivedError = false;
    let firstAttemptIsStart = options.mode === "start" && Boolean(options.params);
    try {
      for (let attempt = 0; attempt < maxAttempts && !entry.cancelled; attempt += 1) {
        let handle: TurnStreamHandle | null = null;
        try {
          if (firstAttemptIsStart && options.params) {
            handle = await this.transport.startTurn({
              ...options.params,
              turnId: ctx.turnId,
              trackId: ctx.trackId,
              agentId: ctx.agentForTurn,
            });
            firstAttemptIsStart = false;
          } else {
            handle = await this.transport.resumeTurn(ctx.turnId, entry.lastSeq);
          }
          entry.close = () => handle?.close();
          const result = await this.consumeHandle(
            handle,
            ctx,
            entry,
            entry.lastSeq === 0 && (options.mode === "resume" || attempt > 0),
          );
          receivedDone = result.receivedDone;
          receivedError = result.receivedError;
          if (receivedDone || receivedError || entry.cancelled) break;
          handle.close();
        } catch (err) {
          if (entry.cancelled) break;
          if (err instanceof TransportRpcError) {
            if (err.status === 404 && !firstAttemptIsStart) {
              this.markTurnNotStreaming(ctx.trackId, ctx.turnId);
              return;
            }
            if (firstAttemptIsStart && err.status && err.status >= 400 && err.status < 500) {
              throw err;
            }
          }
          if (attempt === maxAttempts - 1) throw err;
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }

      if (entry.cancelled) {
        this.markTurnNotStreaming(ctx.trackId, ctx.turnId);
        this.hooks.onToast?.("Stopped current turn.", "info");
        return;
      }
      if (receivedError && options.mode === "start") this.hooks.onFirstTurnFailed?.(ctx.trackId);
      if (!receivedDone && !receivedError) {
        throw new Error("Connection closed before the agent finished responding.");
      }
    } catch (err) {
      if (entry.cancelled) {
        this.markTurnNotStreaming(ctx.trackId, ctx.turnId);
        this.hooks.onToast?.("Stopped current turn.", "info");
        return;
      }
      const message = err instanceof Error ? err.message : "Failed to run ACP turn";
      this.hooks.onToast?.(message, "error");
      if (options.mode === "start") this.hooks.onFirstTurnFailed?.(ctx.trackId);
      this.updateTrackTurns(ctx.trackId, (prev) =>
        prev.map((t) =>
          t.id === ctx.turnId
            ? {
                ...t,
                isStreaming: false,
                incomplete: true,
                error: message,
                answerMarkdown: t.answerMarkdown || `Error: ${message}`,
              }
            : t,
        ),
      );
    } finally {
      if (this.activeTurns.get(ctx.trackId) === entry) {
        this.activeTurns.delete(ctx.trackId);
      }
      this.clearPendingPermissions(ctx.turnId);
      this.markTurnNotStreaming(ctx.trackId, ctx.turnId);
    }
  }

  async executeTurn(params: StreamRequest, ctx: TurnExecutionContext): Promise<void> {
    const entry: ActiveTurnEntry = {
      trackId: ctx.trackId,
      turnId: ctx.turnId,
      agentId: ctx.agentForTurn,
      cwd: params.cwd,
      cancelled: false,
      lastSeq: 0,
      close: null,
    };
    this.activeTurns.set(ctx.trackId, entry);
    await this.driveTurn(entry, ctx, { mode: "start", params });
  }

  private async resumeSummary(summary: TurnSummary): Promise<void> {
    const ctx: TurnExecutionContext = {
      trackId: summary.trackId,
      turnId: summary.turnId,
      agentForTurn: summary.agentId,
      modeToUse: summary.learningMode ?? "explain",
    };
    const entry: ActiveTurnEntry = {
      trackId: ctx.trackId,
      turnId: ctx.turnId,
      agentId: ctx.agentForTurn,
      cwd: this.hooks.getCwd?.(),
      cancelled: false,
      lastSeq: 0,
      close: null,
    };
    this.activeTurns.set(ctx.trackId, entry);
    await this.driveTurn(entry, ctx, { mode: "resume" });
  }

  stopTurn(
    trackId: string,
    fallback?: { agentId: AcpAgentId; cwd?: string },
  ): void {
    const entry = this.activeTurns.get(trackId);
    const agentId = entry?.agentId ?? fallback?.agentId ?? "agy";
    const cwd = entry?.cwd ?? fallback?.cwd;
    void this.transport
      .cancelTurn({ agentId, trackId, cwd })
      .then((res) => {
        if (!entry || this.activeTurns.get(trackId) !== entry) return;
        if (res.cancelled) {
          entry.cancelled = true;
          entry.close?.();
        } else {
          this.hooks.onToast?.("Agent turn could not be cancelled.", "error");
        }
      })
      .catch(() => this.hooks.onToast?.("Failed to stop the agent turn.", "error"));
  }

  async resolvePermission(
    turnId: string,
    requestId: string,
    optionId: string | null,
  ): Promise<void> {
    this.setPendingPermissions((prev) => {
      const list = (prev[turnId] ?? []).filter((item) => item.requestId !== requestId);
      const next = { ...prev };
      if (list.length > 0) next[turnId] = list;
      else delete next[turnId];
      return next;
    });
    try {
      const res = await this.transport.resolvePermission(requestId, optionId);
      if (!res.ok) this.hooks.onToast?.("Permission request expired.", "error");
    } catch {
      this.hooks.onToast?.("Failed to send permission decision.", "error");
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    if (this.draftTimer !== null) clearTimeout(this.draftTimer);
    this.saveTimer = null;
    this.draftTimer = null;
    for (const entry of this.activeTurns.values()) {
      entry.cancelled = true;
      entry.close?.();
    }
    this.activeTurns.clear();
    this.transport.dispose();
  }
}

export function createClientRuntime(transport: ClientTransport): ClientRuntime {
  return new ClientRuntime(transport);
}
