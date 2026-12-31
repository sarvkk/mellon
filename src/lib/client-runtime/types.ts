import type {
  AcpAgentId,
  AcpSessionInfo,
  HarnessTurn,
  LearningMode,
} from "@/lib/acp/protocol";
import type {
  AbortRequest,
  AcpTurnsResponse,
  StreamRequest,
  WorkspaceSnapshotPayload,
} from "@/lib/wire";

export interface RuntimeSession {
  id: string;
  title: string;
  agentId: AcpAgentId;
  updatedAt: string;
  pinned?: boolean;
  archived?: boolean;
  settled?: boolean;
  snoozedUntil?: string;
  projectId?: string;
}

export interface RuntimeDraft {
  id: string;
  text: string;
  agentId: AcpAgentId;
  updatedAt: string;
}

export interface RuntimePermissionRequest {
  requestId: string;
  sessionId?: string;
  title: string;
  description?: string;
  toolKind?: string;
  options: Array<{ optionId: string; kind?: string; name: string }>;
}

export interface RuntimeState {
  sessions: RuntimeSession[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  turnCountsByTrack: Record<string, number>;
  loadingTrackIds: Record<string, boolean>;
  drafts: RuntimeDraft[];
  draftsByTrack: Record<string, string>;
  activeSessionId: string;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  showCalibration: boolean;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
  serverHydrated: boolean;
}

export interface RuntimeWorkspaceSnapshot {
  sessions: RuntimeSession[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  drafts: RuntimeDraft[];
  draftsByTrack: Record<string, string>;
  composerDraft: string;
  activeSessionId: string;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  showCalibration: boolean;
}

export interface WorkspaceLoadResult {
  storage: "sqlite";
  workspace: WorkspaceSnapshotPayload;
  hasData: boolean;
}

export interface TurnStreamFrame {
  seq?: number;
  event: string;
  data: unknown;
}

export interface TurnStreamHandle {
  turnId: string;
  frames: AsyncIterable<TurnStreamFrame>;
  close(): void;
}

export type TurnSummary = AcpTurnsResponse["turns"][number];

export class TransportRpcError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, options?: { status?: number; code?: string; details?: unknown }) {
    super(message);
    this.name = "TransportRpcError";
    this.status = options?.status;
    this.code = options?.code;
    this.details = options?.details;
  }
}

export interface ClientTransport {
  readonly kind: "http" | "ws";
  loadWorkspace(options?: { lazyTurns?: boolean }): Promise<WorkspaceLoadResult | null>;
  loadTrackTurns?(trackId: string): Promise<HarnessTurn[]>;
  saveWorkspace(
    workspace: WorkspaceSnapshotPayload,
  ): Promise<{ savedAt?: string; revision?: string } | null>;
  flushWorkspaceBeacon(workspace: WorkspaceSnapshotPayload): void;
  listTurns(): Promise<TurnSummary[]>;
  startTurn(params: StreamRequest): Promise<TurnStreamHandle>;
  resumeTurn(turnId: string, cursor?: number): Promise<TurnStreamHandle>;
  cancelTurn(params: AbortRequest): Promise<{ cancelled: boolean }>;
  resolvePermission(requestId: string, optionId: string | null): Promise<{ ok: boolean }>;
  dispose(): void;
}

export interface ClientRuntimeHooks {
  getCwd?: () => string | undefined;
  onAgentSession?: (agentId: AcpAgentId, info: AcpSessionInfo) => void;
  onAssistantDone?: (info: {
    trackId: string;
    turnId: string;
    mode: LearningMode;
    answer: string;
  }) => void;
  onFirstTurnFailed?: (trackId: string) => void;
  onLoadError?: (message: string | null) => void;
  onSaveStatus?: (scope: "workspace" | "draft", error: string | null) => void;
  onToast?: (message: string, kind: "info" | "error") => void;
  onWorkspaceHydrated?: (workspace: WorkspaceSnapshotPayload) => void;
}

export interface TurnExecutionContext {
  trackId: string;
  turnId: string;
  agentForTurn: AcpAgentId;
  modeToUse: LearningMode;
}
