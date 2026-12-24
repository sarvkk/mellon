"use client";

import type {
  AcpAgentId,
  AcpAttachment,
  AcpBinaryStatus,
  AcpConfigOptionValue,
  AcpSessionInfo,
  HarnessTurn,
  LearningMode,
} from "@/lib/acp/protocol";
import type { ProjectSummary } from "@/lib/projects";
import type { KnowledgeGraphData, TriagePlan } from "@/lib/knowledge-graph";
import type { LearnerProfile } from "@/lib/learner-profile";
import type { StudyStarter } from "@/lib/study-starters";
import type {
  RuntimeDraft,
  RuntimePermissionRequest,
  RuntimeSession,
} from "@/lib/client-runtime/types";

export interface WorkspaceModalContext {
  sessions: RuntimeSession[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  turns: HarnessTurn[];
  drafts: RuntimeDraft[];
  agentId: AcpAgentId;
  agentStatuses: AcpBinaryStatus[];
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  activeProject: ProjectSummary | null;
  activeSessionId: string;
  activeProjectId: string | null;
  knowledgeGraph: KnowledgeGraphData;
  learnerProfile: LearnerProfile;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
  activeModels: AcpConfigOptionValue[];
  activeModel?: string;
  activeEfforts: AcpConfigOptionValue[];
  activeEffort?: string;
  effectiveCwd: string;
  rechecking: boolean;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  setSelectedModels: (
    value:
      | Partial<Record<AcpAgentId, string>>
      | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>),
  ) => void;
  setSelectedEfforts: (
    value:
      | Partial<Record<AcpAgentId, string>>
      | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>),
  ) => void;
  revertTarget: {
    turn: HarnessTurn;
    checkpoint: NonNullable<HarnessTurn["checkpoint"]>;
  } | null;
  revertingCheckpoint: boolean;
  setRevertTarget: (
    value:
      | { turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]> }
      | null
      | ((
          prev: { turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]> } | null,
        ) =>
          | { turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]> }
          | null),
  ) => void;
  [key: string]: any;
}

export interface WorkspaceShellContext {
  turns: HarnessTurn[];
  sessions: RuntimeSession[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  projects: ProjectSummary[];
  activeProject: ProjectSummary | null;
  handleAddProject?: (dirPath: string) => Promise<void>;
  activeSessionId: string;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
  agentId: AcpAgentId;
  learnerProfile: LearnerProfile;
  learningMode: LearningMode;
  setLearningMode: (mode: LearningMode) => void;
  statusLoaded: boolean;
  needsAuth: boolean;
  needsInstall: boolean;
  rechecking: boolean;
  probingAgent: AcpAgentId | null;
  activeStatus?: AcpBinaryStatus;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  setHandoffOpen: (open: boolean) => void;
  setModelPickerOpen?: (open: boolean) => void;
  setUsageOpen?: (open: boolean) => void;
  setNotesOpen?: (open: boolean) => void;
  setGraphOpen?: (open: boolean) => void;
  setGraphScope?: (scope: "track" | "all") => void;
  setPacksOpen?: (open: boolean) => void;
  setScarCardOpen?: (open: boolean) => void;
  readerOpen?: boolean;
  setReaderOpen?: (open: boolean) => void;
  setAuditOpen?: (open: boolean) => void;
  setMicroDrillOpen?: (open: boolean) => void;
  setSnoozedOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  installedRuntimes: AcpBinaryStatus[];
  handleRecheck: () => void;
  copyCommand: (cmd: string) => void;
  handleAgentChange: (id: AcpAgentId) => void;
  starterItems: StudyStarter[];
  dueReviewConcepts?: string[];
  triagePlan?: TriagePlan;
  trackUsage?: import("@/lib/acp/protocol").UsageSnapshot;
  runPrompt: (
    promptText: string,
    overrideMode?: LearningMode,
    attachments?: AcpAttachment[],
    overrideAgent?: AcpAgentId,
  ) => Promise<void>;
  turnsVirtualizer: import("@tanstack/react-virtual").Virtualizer<HTMLDivElement, Element>;
  isStreaming: boolean;
  activeModel?: string;
  forkFromTurn: (turnIndex: number) => void;
  handleRevertCheckpointClick: (turn: HarnessTurn) => void;
  handleResolvePermission: (
    turnId: string,
    requestId: string,
    optionId: string | null,
  ) => Promise<void>;
  handleFollowUp: (prompt: string) => void;
  [key: string]: any;
}
