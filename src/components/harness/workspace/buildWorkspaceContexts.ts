import type {WorkspaceModalContext, WorkspaceShellContext} from "./workspace-types";
import type {
  AcpAgentId,
  AcpAttachment,
  AcpBinaryStatus,
  AcpSessionInfo,
  AcpSessionMode,
  HarnessTurn,
  LearningMode,
  AcpConfigOptionValue,
} from "@/lib/acp/protocol";
import type {StudySessionSummary, UnsavedDraft} from "@/components/beautiful-ui/SidebarNav";
import type {HttpProviderConfig, HttpProviderId} from "@/lib/llm/providers";
import type {KeybindConfig} from "@/lib/keybinds";
import type {KnowledgeGraphData, TriagePlan} from "@/lib/knowledge-graph";
import type {ProjectSummary} from "@/lib/projects";
import type {LearnerProfile} from "@/lib/learner-profile";
import type {RuntimePermissionRequest} from "@/lib/client-runtime/types";
import type {ClientRuntime} from "@/lib/client-runtime/runtime";
import type {Virtualizer} from "@tanstack/react-virtual";
import type {StudyStarter} from "@/lib/study-starters";
import type {SettingsSection} from "@/components/harness/SettingsSheet";

interface BuildModalContextParams {
  initialSettingsSection: SettingsSection | undefined;
  onSettingsOpenChange: (open: boolean) => void;
  drafts: UnsavedDraft[];
  activeProjectId: string | null;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
  activeEffort: string | undefined;
  activeEfforts: AcpConfigOptionValue[];
  activeModel: string;
  activeModels: AcpConfigOptionValue[];
  activeProject: ProjectSummary | null;
  activeSessionId: string;
  agentId: AcpAgentId;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  agentStatuses: AcpBinaryStatus[];
  allWireEvents: HarnessTurn["rawWireEvents"];
  cmdOpen: boolean;
  copyCommand: (cmd: string) => void;
  cwd: string;
  effectiveCwd: string;
  exportActiveTrackMarkdown: () => void;
  graphOpen: boolean;
  graphScope: "track" | "all";
  packsOpen: boolean;
  scarCardOpen: boolean;
  readerOpen: boolean;
  auditOpen: boolean;
  microDrillOpen: boolean;
  flightSimOpen: boolean;
  handleAgentChange: (id: AcpAgentId) => void;
  handleForkAndRevert: () => Promise<void>;
  handleHandoffConfirm: (toAgentId: AcpAgentId, note: string) => void;
  handleHttpProviderChange: (id: HttpProviderId, config: HttpProviderConfig) => void;
  handleKeybindsChange: (kb: KeybindConfig) => void;
  handleLearnerProfileChange: (profile: LearnerProfile) => void;
  handleRecheck: () => void;
  handleRevertOnly: () => Promise<void>;
  handleSelectSession: (id: string) => void;
  handleUpdateKnowledgeGraph: (next: KnowledgeGraphData) => void;
  handoffOpen: boolean;
  httpProviders: Partial<Record<HttpProviderId, HttpProviderConfig>>;
  inspectorOpen: boolean;
  keybinds: KeybindConfig;
  knowledgeGraph: KnowledgeGraphData;
  learnerProfile: LearnerProfile;
  notesOpen: boolean;
  onDeleteSession: (id: string) => void;
  onRestoreSession: (id: string) => void;
  onSnoozeSession: (id: string, until: string) => void;
  onboardingOpen: boolean;
  openNewDraft: () => void;
  probeErrors: Partial<Record<AcpAgentId, string>>;
  probeHttpProvider: (id: HttpProviderId) => Promise<void>;
  rechecking: boolean;
  revertTarget: {
    turn: HarnessTurn;
    checkpoint: NonNullable<HarnessTurn["checkpoint"]>;
  } | null;
  revertingCheckpoint: boolean;
  runPrompt: (
    promptText: string,
    overrideMode?: LearningMode,
    attachments?: AcpAttachment[],
    overrideAgent?: AcpAgentId,
  ) => Promise<void>;
  scrollToTurn: (turnId: string) => void;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  sessions: StudySessionSummary[];
  setCmdOpen: (open: boolean) => void;
  setGraphOpen: (open: boolean) => void;
  setGraphScope: (scope: "track" | "all") => void;
  setPacksOpen: (open: boolean) => void;
  setScarCardOpen: (open: boolean) => void;
  setReaderOpen: (open: boolean) => void;
  setAuditOpen: (open: boolean) => void;
  setMicroDrillOpen: (open: boolean) => void;
  setFlightSimOpen: (open: boolean) => void;
  setHandoffOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setLearningMode: (mode: LearningMode) => void;
  setNotesOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setRevertTarget: (
    value:
      | {turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]>}
      | null
      | ((
          prev: {turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]>} | null,
        ) =>
          | {turn: HarnessTurn; checkpoint: NonNullable<HarnessTurn["checkpoint"]>}
          | null),
  ) => void;
  setSelectedEfforts: (
    value:
      | Partial<Record<AcpAgentId, string>>
      | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>),
  ) => void;
  setSelectedModels: (
    value:
      | Partial<Record<AcpAgentId, string>>
      | ((prev: Partial<Record<AcpAgentId, string>>) => Partial<Record<AcpAgentId, string>>),
  ) => void;
  setSettingsOpen: (open: boolean) => void;
  setSetupOpen: (open: boolean) => void;
  setShowCalibration: (value: boolean | ((prev: boolean) => boolean)) => void;
  setSnoozedOpen: (open: boolean) => void;
  setUsageOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setupOpen: boolean;
  snoozedOpen: boolean;
  turns: HarnessTurn[];
  turnsByTrack: Record<string, HarnessTurn[]>;
  usageOpen: boolean;
}

export function buildModalContext(params: BuildModalContextParams): WorkspaceModalContext {
  return {
    initialSettingsSection: params.initialSettingsSection,
    onSettingsOpenChange: params.onSettingsOpenChange,
    drafts: params.drafts,
    activeProjectId: params.activeProjectId,
    pendingPermissions: params.pendingPermissions,
    activeEffort: params.activeEffort,
    activeEfforts: params.activeEfforts,
    activeModel: params.activeModel,
    activeModels: params.activeModels,
    activeProject: params.activeProject,
    activeSessionId: params.activeSessionId,
    agentId: params.agentId,
    agentSessions: params.agentSessions,
    agentStatuses: params.agentStatuses,
    allWireEvents: params.allWireEvents,
    cmdOpen: params.cmdOpen,
    copyCommand: params.copyCommand,
    cwd: params.cwd,
    effectiveCwd: params.effectiveCwd,
    exportActiveTrackMarkdown: params.exportActiveTrackMarkdown,
    graphOpen: params.graphOpen,
    graphScope: params.graphScope,
    packsOpen: params.packsOpen,
    scarCardOpen: params.scarCardOpen,
    readerOpen: params.readerOpen,
    auditOpen: params.auditOpen,
    microDrillOpen: params.microDrillOpen,
    flightSimOpen: params.flightSimOpen,
    handleAgentChange: params.handleAgentChange,
    handleForkAndRevert: params.handleForkAndRevert,
    handleHandoffConfirm: params.handleHandoffConfirm,
    handleHttpProviderChange: params.handleHttpProviderChange,
    handleKeybindsChange: params.handleKeybindsChange,
    handleLearnerProfileChange: params.handleLearnerProfileChange,
    handleRecheck: params.handleRecheck,
    handleRevertOnly: params.handleRevertOnly,
    handleSelectSession: params.handleSelectSession,
    handleUpdateKnowledgeGraph: params.handleUpdateKnowledgeGraph,
    handoffOpen: params.handoffOpen,
    httpProviders: params.httpProviders,
    inspectorOpen: params.inspectorOpen,
    keybinds: params.keybinds,
    knowledgeGraph: params.knowledgeGraph,
    learnerProfile: params.learnerProfile,
    notesOpen: params.notesOpen,
    onDeleteSession: params.onDeleteSession,
    onRestoreSession: params.onRestoreSession,
    onSnoozeSession: params.onSnoozeSession,
    onboardingOpen: params.onboardingOpen,
    openNewDraft: params.openNewDraft,
    probeErrors: params.probeErrors,
    probeHttpProvider: params.probeHttpProvider,
    rechecking: params.rechecking,
    revertTarget: params.revertTarget,
    revertingCheckpoint: params.revertingCheckpoint,
    runPrompt: params.runPrompt,
    scrollToTurn: params.scrollToTurn,
    selectedEfforts: params.selectedEfforts,
    selectedModels: params.selectedModels,
    sessions: params.sessions,
    setCmdOpen: params.setCmdOpen,
    setGraphOpen: params.setGraphOpen,
    setGraphScope: params.setGraphScope,
    setPacksOpen: params.setPacksOpen,
    setScarCardOpen: params.setScarCardOpen,
    setReaderOpen: params.setReaderOpen,
    setAuditOpen: params.setAuditOpen,
    setMicroDrillOpen: params.setMicroDrillOpen,
    setFlightSimOpen: params.setFlightSimOpen,
    setHandoffOpen: params.setHandoffOpen,
    setInspectorOpen: params.setInspectorOpen,
    setLearningMode: params.setLearningMode,
    setNotesOpen: params.setNotesOpen,
    setOnboardingOpen: params.setOnboardingOpen,
    setRevertTarget: params.setRevertTarget,
    setSelectedEfforts: params.setSelectedEfforts,
    setSelectedModels: params.setSelectedModels,
    setSettingsOpen: params.setSettingsOpen,
    setSetupOpen: params.setSetupOpen,
    setShowCalibration: params.setShowCalibration,
    setSnoozedOpen: params.setSnoozedOpen,
    setUsageOpen: params.setUsageOpen,
    settingsOpen: params.settingsOpen,
    setupOpen: params.setupOpen,
    snoozedOpen: params.snoozedOpen,
    turns: params.turns,
    turnsByTrack: params.turnsByTrack,
    usageOpen: params.usageOpen,
  };
}

interface BuildShellContextParams {
  turnsByTrack: Record<string, HarnessTurn[]>;
  activeSessionId: string;
  activeModel: string | undefined;
  projects: ProjectSummary[];
  activeProject: ProjectSummary | null;
  handleAddProject?: (dirPath: string) => Promise<void>;
  activeStatus: AcpBinaryStatus | undefined;
  agentId: AcpAgentId;
  agentSessions: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  copyCommand: (cmd: string) => void;
  forkFromTurn: (turnIndex: number) => void;
  handleAgentChange: (id: AcpAgentId) => void;
  handleFollowUp: (q: string) => void;
  handleRecheck: () => void;
  handleResolvePermission: (turnId: string, requestId: string, optionId: string | null) => Promise<void>;
  handleRevertCheckpointClick: (turn: HarnessTurn) => void;
  installedRuntimes: AcpBinaryStatus[];
  isStreaming: boolean;
  learnerProfile: LearnerProfile;
  learningMode: LearningMode;
  setLearningMode: (mode: LearningMode) => void;
  needsAuth: boolean;
  needsInstall: boolean;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
  probingAgent: AcpAgentId | null;
  rechecking: boolean;
  runPrompt: (
    promptText: string,
    overrideMode?: LearningMode,
    attachments?: AcpAttachment[],
    overrideAgent?: AcpAgentId,
  ) => Promise<void>;
  runtime: ClientRuntime;
  sessionMode: AcpSessionMode;
  sessions: StudySessionSummary[];
  setHandoffOpen: (open: boolean) => void;
  setModelPickerOpen: (open: boolean) => void;
  setUsageOpen: (open: boolean) => void;
  setNotesOpen: (open: boolean) => void;
  setGraphOpen: (open: boolean) => void;
  setGraphScope: (scope: "track" | "all") => void;
  setPacksOpen: (open: boolean) => void;
  setScarCardOpen: (open: boolean) => void;
  readerOpen: boolean;
  setReaderOpen: (open: boolean) => void;
  setAuditOpen: (open: boolean) => void;
  setMicroDrillOpen: (open: boolean) => void;
  setFlightSimOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSnoozedOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  starterItems: StudyStarter[];
  dueReviewConcepts: string[];
  triagePlan: TriagePlan;
  trackUsage: import("@/lib/acp/protocol").UsageSnapshot;
  statusLoaded: boolean;
  turns: HarnessTurn[];
  turnsVirtualizer: Virtualizer<HTMLDivElement, Element>;
}

export function buildShellContext(params: BuildShellContextParams): WorkspaceShellContext {
  return {
    turnsByTrack: params.turnsByTrack,
    activeSessionId: params.activeSessionId,
    activeModel: params.activeModel,
    projects: params.projects,
    activeProject: params.activeProject,
    handleAddProject: params.handleAddProject,
    activeStatus: params.activeStatus,
    agentId: params.agentId,
    agentSessions: params.agentSessions,
    copyCommand: params.copyCommand,
    forkFromTurn: params.forkFromTurn,
    handleAgentChange: params.handleAgentChange,
    handleFollowUp: params.handleFollowUp,
    handleRecheck: params.handleRecheck,
    handleResolvePermission: params.handleResolvePermission,
    handleRevertCheckpointClick: params.handleRevertCheckpointClick,
    installedRuntimes: params.installedRuntimes,
    isStreaming: params.isStreaming,
    learnerProfile: params.learnerProfile,
    learningMode: params.learningMode,
    setLearningMode: params.setLearningMode,
    needsAuth: params.needsAuth,
    needsInstall: params.needsInstall,
    pendingPermissions: params.pendingPermissions,
    probingAgent: params.probingAgent,
    rechecking: params.rechecking,
    runPrompt: params.runPrompt,
    runtime: params.runtime,
    sessionMode: params.sessionMode,
    sessions: params.sessions,
    setHandoffOpen: params.setHandoffOpen,
    setModelPickerOpen: params.setModelPickerOpen,
    setUsageOpen: params.setUsageOpen,
    setNotesOpen: params.setNotesOpen,
    setGraphOpen: params.setGraphOpen,
    setGraphScope: params.setGraphScope,
    setPacksOpen: params.setPacksOpen,
    setScarCardOpen: params.setScarCardOpen,
    readerOpen: params.readerOpen,
    setReaderOpen: params.setReaderOpen,
    setAuditOpen: params.setAuditOpen,
    setMicroDrillOpen: params.setMicroDrillOpen,
    setFlightSimOpen: params.setFlightSimOpen,
    setOnboardingOpen: params.setOnboardingOpen,
    setSidebarCollapsed: params.setSidebarCollapsed,
    setSnoozedOpen: params.setSnoozedOpen,
    sidebarCollapsed: params.sidebarCollapsed,
    starterItems: params.starterItems,
    dueReviewConcepts: params.dueReviewConcepts,
    triagePlan: params.triagePlan,
    trackUsage: params.trackUsage,
    statusLoaded: params.statusLoaded,
    turns: params.turns,
    turnsVirtualizer: params.turnsVirtualizer,
  };
}
