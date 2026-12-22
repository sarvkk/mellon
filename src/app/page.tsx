"use client";

import * as React from "react";
import { ArrowDown, ArrowUpRight, Clock3, Copy, GitFork, Network, Paperclip, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  SidebarNav,
  type StudySessionSummary,
  type UnsavedDraft,
} from "@/components/beautiful-ui/SidebarNav";
import { PromptBar } from "@/components/beautiful-ui/PromptBar";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { LoadingState } from "@/components/beautiful-ui/LoadingState";
import { ThinkingTrace } from "@/components/beautiful-ui/ThinkingTrace";
import { ToolChips } from "@/components/beautiful-ui/ToolChips";
import { TaskPlan } from "@/components/beautiful-ui/TaskPlan";
import { StreamingAnswer } from "@/components/beautiful-ui/StreamingAnswer";
import {
  PermissionApprovalCard,
  type PermissionRequestItem,
} from "@/components/beautiful-ui/ApprovalCard";
import { ContextCards } from "@/components/beautiful-ui/ContextCards";
import { CodeBlockDiff } from "@/components/beautiful-ui/CodeBlockDiff";
import { CommandPalette } from "@/components/harness/CommandPalette";
import { AcpInspectorDrawer } from "@/components/harness/AcpInspectorDrawer";
import { TurnMinimap } from "@/components/harness/TurnMinimap";
import {
  UsageDialog,
  aggregateTrackUsage,
  formatCost,
  formatTokens,
} from "@/components/harness/UsageDialog";
import { SettingsSheet, THEME_CHANGE_EVENT } from "@/components/harness/SettingsSheet";
import { SetupModal } from "@/components/harness/SetupModal";
import { SnoozedDialog } from "@/components/harness/SnoozedDialog";
import { NotesDrawer } from "@/components/harness/NotesDrawer";
import { OnboardingModal } from "@/components/harness/OnboardingModal";
import { KnowledgeGraphDialog } from "@/components/harness/KnowledgeGraphDialog";
import { ErrorBoundary } from "@/components/harness/ErrorBoundary";
import { formatTrackAsMarkdown, slugifyFilename } from "@/lib/track-export";
import {
  DEFAULT_LEARNER_PROFILE,
  compileLearnerSystemPrompt,
  loadLearnerProfile,
  saveLearnerProfile,
  type LearnerProfile,
} from "@/lib/learner-profile";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  extractConceptsFromAnswer,
  loadKnowledgeGraph,
  mergeConceptsIntoGraph,
  saveKnowledgeGraph,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  DEFAULT_EFFORT_OPTIONS,
  DEFAULT_MODELS_BY_AGENT,
  contextLimitForModel,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
  type AcpSessionMode,
  type HarnessTurn,
  type LearningMode,
  type ThinkingStep,
  type ToolCallChip,
  type UsageSnapshot,
  type AcpAttachment,
} from "@/lib/acp/protocol";

import {
  DEFAULT_HTTP_PROVIDERS,
  HTTP_PROVIDERS_STORAGE_KEY,
  isHttpAgentId,
  type HttpProviderConfig,
  type HttpProviderId,
} from "@/lib/llm/providers";
import {
  DEFAULT_KEYBIND_CONFIG,
  LEARNING_MODES_ORDER,
  getEffectiveCombo,
  loadKeybindConfig,
  matchesCombo,
  saveKeybindConfig,
  type KeybindConfig,
} from "@/lib/keybinds";
import {
  ACTIVE_PROJECT_STORAGE_KEY,
  PROJECTS_STORAGE_KEY,
  type ProjectSummary,
} from "@/lib/projects";

const STORAGE_KEY = "mellon:v1";
const LEGACY_STORAGE_KEY = "learnharness-acp:v1";
const DRAFTS_STORAGE_KEY = "mellon-drafts:v1";

const STARTER_TOPICS = [
  {
    title: "Build a 4-step study plan on any topic",
    prompt: "/plan Build a 4-step study plan to understand how modern AI coding agents work under the hood",
    mode: "plan",
  },
  {
    title: "Walk through a real coding pattern",
    prompt: "/code Walk me through building a clean streaming fetch hook in React 19 with cancellation",
    mode: "code",
  },
  {
    title: "Test my intuition with a teach-back",
    prompt: "/feynman Explain KV caching in LLM inference and quiz me on the memory bottlenecks",
    mode: "feynman",
  },
];

const DRAFT_SESSION_ID = "";

interface PersistedState {
  sessions: StudySessionSummary[];
  activeSessionId: string;
  drafts?: UnsavedDraft[];
  draftsByTrack?: Record<string, string>;
  composerDraft?: string;
  turnsByTrack: Record<string, HarnessTurn[]>;
  selectedModels: Partial<Record<AcpAgentId, string>>;
  selectedEfforts: Partial<Record<AcpAgentId, string>>;
  showCalibration: boolean;
}

function modelConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find((c) => c.id === "model" || c.category === "model");
}

function effortConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find(
    (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
  );
}

export default function MellonPage() {
  const [agentId, setAgentId] = React.useState<AcpAgentId>("opencode");
  const [sessionMode, setSessionMode] = React.useState<AcpSessionMode>("plan");
  const [learningMode, setLearningMode] = React.useState<LearningMode>("explain");

  const [agentStatuses, setAgentStatuses] = React.useState<AcpBinaryStatus[]>(
    ACP_AGENT_IDS.map((id) => ({ id, command: ACP_AGENTS[id].command, installed: false })),
  );
  const [statusLoaded, setStatusLoaded] = React.useState(false);
  const [statusError, setStatusError] = React.useState(false);
  const [isNearBottom, setIsNearBottom] = React.useState(true);
  const [rechecking, setRechecking] = React.useState(false);
  const [probeErrors, setProbeErrors] = React.useState<Partial<Record<AcpAgentId, string>>>({});
  const [cwd, setCwd] = React.useState("");
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = React.useState<string | null>(null);
  const [sessions, setSessions] = React.useState<StudySessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = React.useState(DRAFT_SESSION_ID);
  const [drafts, setDrafts] = React.useState<UnsavedDraft[]>([]);
  const [draftsByTrack, setDraftsByTrack] = React.useState<Record<string, string>>({});
  const [activeDraftId, setActiveDraftId] = React.useState<string | null>(null);
  const [promptInput, setPromptInput] = React.useState("");
  const promptInputRef = React.useRef("");
  const [turnsByTrack, setTurnsByTrack] = React.useState<Record<string, HarnessTurn[]>>({});
  const [showCalibration, setShowCalibration] = React.useState(true);
  const [agentSessions, setAgentSessions] = React.useState<Partial<Record<AcpAgentId, AcpSessionInfo>>>({});
  const [selectedModels, setSelectedModels] = React.useState<Partial<Record<AcpAgentId, string>>>({});
  const [selectedEfforts, setSelectedEfforts] = React.useState<Partial<Record<AcpAgentId, string>>>({});
  const [probingAgent, setProbingAgent] = React.useState<AcpAgentId | null>(null);
  const [hydrated, setHydrated] = React.useState(false);
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [usageOpen, setUsageOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [setupOpen, setSetupOpen] = React.useState(false);
  const [onboardingOpen, setOnboardingOpen] = React.useState(false);
  const [graphOpen, setGraphOpen] = React.useState(false);
  const [graphScope, setGraphScope] = React.useState<"track" | "all">("all");
  const [learnerProfile, setLearnerProfile] = React.useState<LearnerProfile>(DEFAULT_LEARNER_PROFILE);
  const [knowledgeGraph, setKnowledgeGraph] = React.useState<KnowledgeGraphData>(EMPTY_KNOWLEDGE_GRAPH);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [modelPickerOpen, setModelPickerOpen] = React.useState(false);
  const [httpProviders, setHttpProviders] = React.useState<
    Record<HttpProviderId, HttpProviderConfig>
  >(DEFAULT_HTTP_PROVIDERS);
  const [keybinds, setKeybinds] = React.useState<KeybindConfig>(DEFAULT_KEYBIND_CONFIG);
  const [pendingPermissions, setPendingPermissions] = React.useState<
    Record<string, PermissionRequestItem[]>
  >({});
  const promptTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const feedScrollRef = React.useRef<HTMLDivElement | null>(null);
  const abortControllersRef = React.useRef<
    Map<string, { controller: AbortController; agentId: AcpAgentId; cwd?: string }>
  >(new Map());
  const quotaWarnedRef = React.useRef(false);
  const probedAgentsRef = React.useRef<Set<AcpAgentId>>(new Set());

  // Restore persisted learning tracks (client only).
  React.useEffect(() => {
    try {
      const raw =
        window.localStorage.getItem(STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<PersistedState>;
        const cleanedTurns: Record<string, HarnessTurn[]> = {};
        if (saved.turnsByTrack && typeof saved.turnsByTrack === "object") {
          for (const [trackId, list] of Object.entries(saved.turnsByTrack)) {
            if (!Array.isArray(list)) continue;
            cleanedTurns[trackId] = list.map((t) => ({ ...t, isStreaming: false }));
          }
          setTurnsByTrack(cleanedTurns);
        }
        const restoredSessions = Array.isArray(saved.sessions)
          ? saved.sessions.filter((s) => {
              const hasTurns = (cleanedTurns[s.id]?.length ?? 0) > 0;
              const isPlaceholder =
                s.title === "New track" || (s.id === "track-1" && s.title === "Getting Started");
              return hasTurns || !isPlaceholder;
            })
          : [];
        setSessions(restoredSessions);
        const restoredDraftsByTrack: Record<string, string> = {};
        let restoredDraftList: UnsavedDraft[] = [];
        let restoredComposerDraft = "";

        if (saved.draftsByTrack && typeof saved.draftsByTrack === "object") {
          for (const [trackId, text] of Object.entries(saved.draftsByTrack)) {
            if (typeof text === "string" && text.length > 0 && restoredSessions.some((s) => s.id === trackId)) {
              restoredDraftsByTrack[trackId] = text;
            }
          }
        }
        if (Array.isArray(saved.drafts)) {
          restoredDraftList = saved.drafts.filter(
            (d) => d && typeof d.text === "string" && d.text.trim(),
          );
        }
        if (typeof saved.composerDraft === "string") {
          restoredComposerDraft = saved.composerDraft;
        }

        // Prefer dedicated lightweight drafts store if present.
        try {
          const rawDrafts = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
          if (rawDrafts) {
            const parsedDrafts = JSON.parse(rawDrafts) as {
              drafts?: UnsavedDraft[];
              draftsByTrack?: Record<string, string>;
              composerDraft?: string;
            };
            if (Array.isArray(parsedDrafts.drafts)) {
              restoredDraftList = parsedDrafts.drafts.filter(
                (d) => d && typeof d.text === "string" && d.text.trim(),
              );
            }
            if (parsedDrafts.draftsByTrack && typeof parsedDrafts.draftsByTrack === "object") {
              for (const key of Object.keys(restoredDraftsByTrack)) {
                delete restoredDraftsByTrack[key];
              }
              for (const [trackId, text] of Object.entries(parsedDrafts.draftsByTrack)) {
                if (
                  typeof text === "string" &&
                  text.length > 0 &&
                  restoredSessions.some((s) => s.id === trackId)
                ) {
                  restoredDraftsByTrack[trackId] = text;
                }
              }
            }
            if (typeof parsedDrafts.composerDraft === "string") {
              restoredComposerDraft = parsedDrafts.composerDraft;
            }
          }
        } catch {
          // ignore corrupted drafts store
        }

        setDraftsByTrack(restoredDraftsByTrack);
        setDrafts(restoredDraftList);

        const restoredActiveId =
          typeof saved.activeSessionId === "string" &&
          restoredSessions.some((s) => s.id === saved.activeSessionId)
            ? saved.activeSessionId
            : DRAFT_SESSION_ID;
        setActiveSessionId(restoredActiveId);
        const initialPrompt = restoredActiveId
          ? (restoredDraftsByTrack[restoredActiveId] ?? "")
          : restoredComposerDraft;
        setPromptInput(initialPrompt);
        promptInputRef.current = initialPrompt;
        if (saved.selectedModels && typeof saved.selectedModels === "object") {
          setSelectedModels(saved.selectedModels);
        }
        if (saved.selectedEfforts && typeof saved.selectedEfforts === "object") {
          setSelectedEfforts(saved.selectedEfforts);
        }
        if (typeof saved.showCalibration === "boolean") setShowCalibration(saved.showCalibration);
      }
    } catch {
      // corrupted storage; fall back to defaults
    }
    try {
      const rawProviders = window.localStorage.getItem(HTTP_PROVIDERS_STORAGE_KEY);
      if (rawProviders) {
        const parsed = JSON.parse(rawProviders) as Partial<
          Record<HttpProviderId, Partial<HttpProviderConfig>>
        >;
        setHttpProviders({
          local: { ...DEFAULT_HTTP_PROVIDERS.local, ...(parsed.local ?? {}) },
          api: { ...DEFAULT_HTTP_PROVIDERS.api, ...(parsed.api ?? {}) },
        });
      }
    } catch {
      // ignore corrupted provider config
    }
    try {
      const rawProjects = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
      if (rawProjects) {
        const parsed = JSON.parse(rawProjects) as ProjectSummary[];
        if (Array.isArray(parsed)) setProjects(parsed.filter((p) => p && p.id && p.path));
      }
      const savedActiveProj = window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY);
      if (savedActiveProj) setActiveProjectId(savedActiveProj);
    } catch {
      // ignore corrupted projects config
    }
    setKeybinds(loadKeybindConfig());
    const localProfile = loadLearnerProfile();
    setLearnerProfile(localProfile);
    if (localProfile.defaultMode) setLearningMode(localProfile.defaultMode);
    setKnowledgeGraph(loadKnowledgeGraph());
    setHydrated(true);

    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { profile?: LearnerProfile | null } | null) => {
        if (data?.profile) {
          setLearnerProfile(data.profile);
          saveLearnerProfile(data.profile);
          if (data.profile.defaultMode) setLearningMode(data.profile.defaultMode);
        }
      })
      .catch(() => {});

    fetch("/api/knowledge-graph")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { graph?: KnowledgeGraphData } | null) => {
        if (data?.graph && Array.isArray(data.graph.nodes) && data.graph.nodes.length > 0) {
          setKnowledgeGraph(data.graph);
          saveKnowledgeGraph(data.graph);
        }
      })
      .catch(() => {});
  }, []);

  // Ensure previously saved projects from localStorage are registered in the server allowlist.
  const syncedProjectsRef = React.useRef(false);
  React.useEffect(() => {
    if (!hydrated || syncedProjectsRef.current || projects.length === 0) return;
    syncedProjectsRef.current = true;
    for (const proj of projects) {
      fetch("/api/projects/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: proj.path }),
      }).catch(() => {
        // best-effort registration
      });
    }
  }, [hydrated, projects]);

  const anyStreaming = React.useMemo(
    () => Object.values(turnsByTrack).some((list) => list.some((t) => t.isStreaming)),
    [turnsByTrack],
  );

  // Persist heavy track/turn history debounced when idle (never at 10 Hz during streaming,
  // and never storing multi-megabyte base64 attachment blobs in localStorage).
  React.useEffect(() => {
    if (!hydrated || anyStreaming) return;
    const handle = window.setTimeout(() => {
      const trimmedTurns: Record<string, HarnessTurn[]> = {};
      for (const [trackId, list] of Object.entries(turnsByTrack)) {
        trimmedTurns[trackId] = list.map((t) => ({
          ...t,
          isStreaming: false,
          elapsedSeconds: Math.round(t.elapsedSeconds * 10) / 10,
          attachments: t.attachments?.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            size: a.size,
            data: "",
          })),
          rawWireEvents: Array.isArray(t.rawWireEvents) ? t.rawWireEvents.slice(-200) : [],
        }));
      }
      try {
        const payload: PersistedState = {
          sessions,
          activeSessionId,
          turnsByTrack: trimmedTurns,
          selectedModels,
          selectedEfforts,
          showCalibration,
        };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (err) {
        if (
          !quotaWarnedRef.current &&
          err instanceof DOMException &&
          (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED")
        ) {
          quotaWarnedRef.current = true;
          toast.error("Browser storage is full — delete old tracks to keep saving history.");
        }
      }
    }, 300);
    return () => window.clearTimeout(handle);
  }, [
    hydrated,
    anyStreaming,
    sessions,
    activeSessionId,
    turnsByTrack,
    selectedModels,
    selectedEfforts,
    showCalibration,
  ]);

  // Persist lightweight drafts separately and flush any in-flight typing on page close.
  const saveDraftsNow = React.useCallback(
    (overrideText?: string) => {
      if (!hydrated) return;
      const liveText = overrideText ?? promptInputRef.current;
      const nextDraftsByTrack = { ...draftsByTrack };
      if (activeSessionId) {
        if (liveText.length > 0) nextDraftsByTrack[activeSessionId] = liveText;
        else delete nextDraftsByTrack[activeSessionId];
      }
      const nextDrafts =
        activeDraftId && !activeSessionId
          ? liveText.trim().length > 0
            ? drafts.map((d) => (d.id === activeDraftId ? { ...d, text: liveText } : d))
            : drafts.filter((d) => d.id !== activeDraftId)
          : drafts;
      try {
        window.localStorage.setItem(
          DRAFTS_STORAGE_KEY,
          JSON.stringify({
            drafts: nextDrafts,
            draftsByTrack: nextDraftsByTrack,
            composerDraft: !activeSessionId && !activeDraftId ? liveText : "",
          }),
        );
      } catch {
        // ignore
      }
    },
    [hydrated, activeSessionId, activeDraftId, drafts, draftsByTrack],
  );

  React.useEffect(() => {
    saveDraftsNow(promptInput);
  }, [saveDraftsNow, promptInput]);

  React.useEffect(() => {
    const onBeforeUnload = () => saveDraftsNow();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveDraftsNow]);

  const handleLearnerProfileChange = React.useCallback((next: LearnerProfile) => {
    const updated = { ...next, updatedAt: new Date().toISOString() };
    setLearnerProfile(updated);
    saveLearnerProfile(updated);
    if (updated.defaultMode) setLearningMode(updated.defaultMode);
    fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: updated }),
    }).catch(() => {});
  }, []);

  const handleUpdateKnowledgeGraph = React.useCallback((next: KnowledgeGraphData) => {
    setKnowledgeGraph(next);
    saveKnowledgeGraph(next);
    fetch("/api/knowledge-graph", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ graph: next }),
    }).catch(() => {});
  }, []);

  const knowledgeGraphRef = React.useRef(knowledgeGraph);
  knowledgeGraphRef.current = knowledgeGraph;

  React.useEffect(() => {
    if (hydrated && !learnerProfile.onboardingCompleted) {
      setOnboardingOpen(true);
    }
  }, [hydrated, learnerProfile.onboardingCompleted]);

  const refreshAgentStatuses = React.useCallback((autoPickInstalled = false) => {
    setRechecking(true);
    setStatusError(false);
    fetch("/api/acp/status")
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (Array.isArray(data.agents)) {
          const list = data.agents as AcpBinaryStatus[];
          setAgentStatuses(list);
          if (autoPickInstalled) {
            setAgentId((current) => {
              const currentInstalled = list.find((a) => a.id === current)?.installed;
              if (currentInstalled) return current;
              const firstInstalled = list.find((a) => a.installed);
              return firstInstalled ? firstInstalled.id : current;
            });
          }
        }
        if (data.cwd) setCwd(data.cwd);
      })
      .catch(() => {
        setStatusError(true);
      })
      .finally(() => {
        setStatusLoaded(true);
        setRechecking(false);
      });
  }, []);

  React.useEffect(() => {
    refreshAgentStatuses(true);
  }, [refreshAgentStatuses]);

  React.useEffect(() => {
    const expireSnoozed = () => {
      const now = Date.now();
      setSessions((prev) => {
        let changed = false;
        const next = prev.map((session) => {
          if (session.snoozedUntil && Date.parse(session.snoozedUntil) <= now) {
            changed = true;
            return { ...session, snoozedUntil: undefined };
          }
          return session;
        });
        return changed ? next : prev;
      });
    };
    expireSnoozed();
    const timer = window.setInterval(expireSnoozed, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleHttpProviderChange = React.useCallback(
    (id: HttpProviderId, next: HttpProviderConfig) => {
      setHttpProviders((prev) => {
        const updated = { ...prev, [id]: next };
        try {
          window.localStorage.setItem(HTTP_PROVIDERS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      if (next.customModel?.trim()) {
        setSelectedModels((prev) => ({ ...prev, [id]: next.customModel!.trim() }));
      }
    },
    [],
  );

  const probeHttpProvider = React.useCallback(
    async (id: HttpProviderId) => {
      setProbingAgent(id);
      try {
        const res = await fetch("/api/acp/models", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agentId: id, providerConfig: httpProviders[id] }),
        });
        const data = (await res.json().catch(() => null)) as {
          session?: AcpSessionInfo;
          reachable?: boolean;
          error?: string;
        } | null;

        if (data?.session) {
          setAgentSessions((prev) => ({ ...prev, [id]: data.session! }));
          const firstModel = modelConfigFor(data.session)?.currentValue;
          if (firstModel) {
            setSelectedModels((prev) => (prev[id] ? prev : { ...prev, [id]: firstModel }));
          }
        }
        setAgentStatuses((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  installed: Boolean(data?.reachable) || id === "api",
                  path: httpProviders[id].baseUrl,
                  version: httpProviders[id].standard,
                }
              : a,
          ),
        );
        if (data?.error) {
          setProbeErrors((prev) => ({ ...prev, [id]: data.error }));
        } else {
          setProbeErrors((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
      } catch (err) {
        setProbeErrors((prev) => ({
          ...prev,
          [id]: err instanceof Error ? err.message : "Failed to reach provider",
        }));
      } finally {
        setProbingAgent((cur) => (cur === id ? null : cur));
      }
    },
    [httpProviders],
  );

  const activeProject = React.useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );
  const effectiveCwd = activeProject?.path || cwd;

  const persistProjects = React.useCallback(
    (nextProjects: ProjectSummary[], nextActiveId: string | null) => {
      setProjects(nextProjects);
      setActiveProjectId(nextActiveId);
      try {
        window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(nextProjects));
        if (nextActiveId) {
          window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, nextActiveId);
        } else {
          window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
        }
      } catch {
        // ignore
      }
    },
    [],
  );

  const handleAddProject = React.useCallback(
    async (dirPath: string) => {
      const res = await fetch("/api/projects/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: dirPath }),
      });
      const data = (await res.json().catch(() => null)) as {
        project?: Omit<ProjectSummary, "id" | "addedAt">;
        error?: string;
      } | null;
      if (!res.ok || !data?.project) {
        throw new Error(data?.error || "Could not read directory.");
      }
      const existing = projects.find((p) => p.path === data.project!.path);
      const entry: ProjectSummary = {
        id: existing?.id || `proj-${Date.now()}`,
        name: data.project.name,
        path: data.project.path,
        files: data.project.files,
        skillNames: data.project.skillNames,
        addedAt: existing?.addedAt || new Date().toISOString(),
      };
      const nextList = existing
        ? projects.map((p) => (p.id === existing.id ? entry : p))
        : [entry, ...projects];
      persistProjects(nextList, entry.id);
      probedAgentsRef.current.clear();
      toast.success(
        `Project ${entry.name} added${entry.files.length ? ` · ${entry.files.length} docs/skills` : ""}`,
      );
    },
    [projects, persistProjects],
  );

  const handleSelectProject = React.useCallback(
    (id: string | null) => {
      persistProjects(projects, id);
      probedAgentsRef.current.clear();
    },
    [projects, persistProjects],
  );

  const handleRemoveProject = React.useCallback(
    (id: string) => {
      const removed = projects.find((p) => p.id === id);
      const prevProjects = projects;
      const prevActive = activeProjectId;
      const nextList = projects.filter((p) => p.id !== id);
      const nextActive = activeProjectId === id ? null : activeProjectId;
      persistProjects(nextList, nextActive);
      toast(removed ? `Removed project "${removed.name}".` : "Project removed.", {
        duration: 6000,
        action: removed
          ? {
              label: "Undo",
              onClick: () => persistProjects(prevProjects, prevActive),
            }
          : undefined,
      });
    },
    [projects, activeProjectId, persistProjects],
  );

  // Pre-load live models & effort options as soon as an installed runtime is selected.
  React.useEffect(() => {
    if (isHttpAgentId(agentId)) {
      if (probedAgentsRef.current.has(agentId)) return;
      probedAgentsRef.current.add(agentId);
      void probeHttpProvider(agentId);
      return;
    }

    const status = agentStatuses.find((a) => a.id === agentId);
    if (!status?.installed) return;
    if (probedAgentsRef.current.has(agentId)) return;
    probedAgentsRef.current.add(agentId);

    const params = new URLSearchParams({ agentId });
    if (effectiveCwd) params.set("cwd", effectiveCwd);

    let cancelled = false;
    setProbingAgent(agentId);

    fetch(`/api/acp/models?${params.toString()}`)
      .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => null) }))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok || !data?.session) {
          const errMsg = typeof data?.error === "string" ? data.error : undefined;
          if (errMsg) setProbeErrors((prev) => ({ ...prev, [agentId]: errMsg }));
          return;
        }
        setProbeErrors((prev) => {
          if (!prev[agentId]) return prev;
          const next = { ...prev };
          delete next[agentId];
          return next;
        });
        const info = data.session as AcpSessionInfo;
        setAgentSessions((prev) => ({ ...prev, [agentId]: info }));
        const currentModel = modelConfigFor(info)?.currentValue;
        if (currentModel) {
          setSelectedModels((prev) =>
            prev[agentId] ? prev : { ...prev, [agentId]: currentModel },
          );
        }
        const currentEffort = effortConfigFor(info)?.currentValue;
        if (currentEffort) {
          setSelectedEfforts((prev) =>
            prev[agentId] ? prev : { ...prev, [agentId]: currentEffort },
          );
        }
      })
      .catch(() => {
        probedAgentsRef.current.delete(agentId);
      })
      .finally(() => {
        if (!cancelled) setProbingAgent((cur) => (cur === agentId ? null : cur));
      });

    return () => {
      cancelled = true;
    };
  }, [agentId, agentStatuses, effectiveCwd, probeHttpProvider]);

  const turns = React.useMemo(
    () => (activeSessionId ? (turnsByTrack[activeSessionId] ?? []) : []),
    [activeSessionId, turnsByTrack],
  );
  const isStreaming = turns.some((t) => t.isStreaming);
  const allWireEvents = React.useMemo(() => turns.flatMap((t) => t.rawWireEvents), [turns]);

  const activeModelConfig = modelConfigFor(agentSessions[agentId]);
  const liveModels: AcpConfigOptionValue[] = activeModelConfig?.options ?? [];
  const activeModels: AcpConfigOptionValue[] =
    liveModels.length > 0 ? liveModels : DEFAULT_MODELS_BY_AGENT[agentId];
  const activeModel =
    selectedModels[agentId] || activeModelConfig?.currentValue || activeModels[0]?.value;

  const activeEffortConfig = effortConfigFor(agentSessions[agentId]);
  const activeEfforts: AcpConfigOptionValue[] =
    activeEffortConfig?.options && activeEffortConfig.options.length > 0
      ? activeEffortConfig.options
      : DEFAULT_EFFORT_OPTIONS;
  const activeEffort =
    selectedEfforts[agentId] || activeEffortConfig?.currentValue || activeEfforts[0]?.value;

  const trackUsage = React.useMemo(
    () => aggregateTrackUsage(turns, contextLimitForModel(agentId, activeModel)),
    [turns, agentId, activeModel],
  );

  const handleAgentChange = (id: AcpAgentId) => {
    setAgentId(id);
    toast.success(`Runtime switched to ${ACP_AGENTS[id].label}`);
  };

  const updateTrackTurns = React.useCallback(
    (trackId: string, updater: (prev: HarnessTurn[]) => HarnessTurn[]) => {
      setTurnsByTrack((prev) => ({ ...prev, [trackId]: updater(prev[trackId] ?? []) }));
    },
    [],
  );

  const runPrompt = async (
    promptText: string,
    overrideMode?: LearningMode,
    attachments?: AcpAttachment[],
  ) => {
    const trimmedPrompt = promptText.trim();
    if (!trimmedPrompt) return;

    const modeFromSlash = trimmedPrompt.match(/^\/(explain|plan|feynman|quiz|code)\b/)?.[1] as
      | LearningMode
      | undefined;
    const modeToUse = overrideMode || modeFromSlash || learningMode;
    const agentForTurn = agentId;
    const isDraft = !activeSessionId || !sessions.some((s) => s.id === activeSessionId);
    const trackId = isDraft ? `track-${Date.now()}` : activeSessionId;
    if (!isDraft && abortControllersRef.current.has(trackId)) {
      toast("A turn is already running on this track.");
      return;
    }
    const turnId = `turn-${Date.now()}`;
    const modelForTurn =
      selectedModels[agentForTurn] ||
      modelConfigFor(agentSessions[agentForTurn])?.currentValue ||
      DEFAULT_MODELS_BY_AGENT[agentForTurn][0]?.value;
    const effortForTurn =
      selectedEfforts[agentForTurn] ||
      effortConfigFor(agentSessions[agentForTurn])?.currentValue;
    const startedAt = performance.now();

    const derivedTitle = trimmedPrompt.replace(/^\/\w+\s*/, "").trim().slice(0, 48) || "New track";
    if (isDraft) {
      if (activeDraftId) {
        setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
        setActiveDraftId(null);
      }
      setSessions((prev) => [
        {
          id: trackId,
          title: derivedTitle,
          agentId: agentForTurn,
          updatedAt: "Just now",
          projectId: activeProject?.id,
        },
        ...prev,
      ]);
      setActiveSessionId(trackId);
    } else {
      setDraftsByTrack((prev) => {
        if (!(trackId in prev)) return prev;
        const next = { ...prev };
        delete next[trackId];
        return next;
      });
      const existingTurns = turnsByTrack[trackId] ?? [];
      const shouldTitle =
        existingTurns.length === 0 &&
        (activeSessionId === "track-1" ||
          (sessions.find((s) => s.id === trackId)?.title ?? "").startsWith("New track"));
      if (shouldTitle) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === trackId
              ? { ...s, title: derivedTitle, agentId: agentForTurn, updatedAt: "Just now" }
              : s,
          ),
        );
      } else {
        setSessions((prev) =>
          prev.map((s) => (s.id === trackId ? { ...s, updatedAt: "Just now" } : s)),
        );
      }
    }

    const newTurn: HarnessTurn = {
      id: turnId,
      role: "assistant",
      agentId: agentForTurn,
      model: modelForTurn,
      sessionMode,
      learningMode: modeToUse,
      prompt: promptText,
      attachments,
      createdAt: new Date().toISOString(),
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

    updateTrackTurns(trackId, (prev) => [...prev, newTurn]);

    const timer = window.setInterval(() => {
      updateTrackTurns(trackId, (prev) =>
        prev.map((t) =>
          t.id === turnId ? { ...t, elapsedSeconds: (performance.now() - startedAt) / 1000 } : t,
        ),
      );
    }, 100);

    const controller = new AbortController();
    const cwdForTurn = effectiveCwd || undefined;
    abortControllersRef.current.set(trackId, {
      controller,
      agentId: agentForTurn,
      cwd: cwdForTurn,
    });

    try {
      const res = await fetch("/api/acp/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: promptText,
          agentId: agentForTurn,
          trackId,
          sessionMode,
          learningMode: modeToUse,
          model: modelForTurn,
          effort: effortForTurn,
          attachments,
          cwd: cwdForTurn,
          learnerPrompt: compileLearnerSystemPrompt(learnerProfile),
          providerConfig: isHttpAgentId(agentForTurn) ? httpProviders[agentForTurn] : undefined,
          history: isHttpAgentId(agentForTurn)
            ? (turnsByTrack[trackId] ?? []).map((t) => ({
                prompt: t.prompt,
                answer: t.answerMarkdown,
              }))
            : undefined,
        }),
      });

      if (!res.ok) {
        let errMessage = `HTTP ${res.status} ${res.statusText}`;
        try {
          const text = await res.text();
          if (text) {
            try {
              const parsed = JSON.parse(text) as { error?: string; message?: string };
              errMessage = parsed.error || parsed.message || text.slice(0, 300);
            } catch {
              errMessage = text.slice(0, 300);
            }
          }
        } catch {
          // keep status message
        }
        throw new Error(errMessage);
      }

      if (!res.body) throw new Error("No response stream returned");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedDone = false;
      let receivedError = false;
      let accumulatedAnswer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventName = eventMatch[1].trim();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let data: any;
          try {
            data = JSON.parse(dataMatch[1]);
          } catch {
            continue;
          }

          if (eventName === "permission") {
            const perm = data as PermissionRequestItem;
            if (perm?.requestId) {
              setPendingPermissions((prev) => ({
                ...prev,
                [turnId]: [...(prev[turnId] ?? []), perm],
              }));
            }
            continue;
          }

          if (eventName === "delta" && typeof data?.text === "string") {
            accumulatedAnswer += data.text;
          }
          if (eventName === "done") {
            receivedDone = true;
            const { extracted } = extractConceptsFromAnswer(accumulatedAnswer);
            if (extracted) {
              const merged = mergeConceptsIntoGraph(knowledgeGraphRef.current, extracted, {
                trackId,
                turnId,
                mode: modeToUse,
                projectId: activeProject?.id,
              });
              handleUpdateKnowledgeGraph(merged);
            }
          }
          if (eventName === "error") receivedError = true;

          if (eventName === "session") {
            const info = data as AcpSessionInfo;
            setAgentSessions((prev) => ({ ...prev, [agentForTurn]: info }));
            const currentModel = modelConfigFor(info)?.currentValue;
            if (currentModel) {
              setSelectedModels((prev) =>
                prev[agentForTurn] ? prev : { ...prev, [agentForTurn]: currentModel },
              );
            }
          }

          updateTrackTurns(trackId, (prev) =>
            prev.map((t) => {
              if (t.id !== turnId) return t;
              switch (eventName) {
                case "wire":
                  return { ...t, rawWireEvents: [...t.rawWireEvents, data] };
                case "thinking": {
                  const incoming = data as ThinkingStep;
                  const idx = t.thinkingSteps.findIndex((s) => s.id === incoming.id);
                  if (idx >= 0) {
                    const thinkingSteps = t.thinkingSteps.slice();
                    const prior = thinkingSteps[idx];
                    thinkingSteps[idx] = {
                      ...prior,
                      label: (prior.label + incoming.label).slice(-8000),
                      detail: incoming.detail ?? prior.detail,
                      status: incoming.status ?? prior.status,
                    };
                    return { ...t, thinkingSteps };
                  }
                  return { ...t, thinkingSteps: [...t.thinkingSteps, incoming] };
                }
                case "tool": {
                  const incoming = data as ToolCallChip;
                  const idx = t.toolCalls.findIndex((c) => c.id === incoming.id);
                  if (idx >= 0) {
                    const toolCalls = t.toolCalls.slice();
                    toolCalls[idx] = {
                      ...toolCalls[idx],
                      ...incoming,
                      subtitle: incoming.subtitle ?? toolCalls[idx].subtitle,
                    };
                    return { ...t, toolCalls };
                  }
                  return { ...t, toolCalls: [...t.toolCalls, incoming] };
                }
                case "context":
                  return { ...t, contextChunks: data.chunks || [] };
                case "plan":
                  return { ...t, taskPlan: data };
                case "delta":
                  return { ...t, answerMarkdown: t.answerMarkdown + (data.text || "") };
                case "code":
                  return { ...t, codeSnippet: data };
                case "meta":
                  return { ...t, sources: data.sources || [], followUps: data.followUps || [] };
                case "usage":
                  return { ...t, usage: data as UsageSnapshot };
                case "session":
                  return t;
                case "error":
                  toast.error(data.message || "Agent execution error");
                  return {
                    ...t,
                    isStreaming: false,
                    thinkingSteps: t.thinkingSteps.map((s) =>
                      s.status === "running" ? { ...s, status: "done" } : s,
                    ),
                    answerMarkdown:
                      t.answerMarkdown ||
                      `Could not run ${ACP_AGENTS[agentForTurn].shortLabel}: ${data.message}`,
                  };
                case "done":
                  return {
                    ...t,
                    isStreaming: false,
                    thinkingSteps: t.thinkingSteps.map((s) =>
                      s.status === "running" ? { ...s, status: "done" } : s,
                    ),
                    toolCalls: t.toolCalls.map((c) =>
                      c.status === "running" ? { ...c, status: "done" } : c,
                    ),
                  };
                default:
                  return t;
              }
            }),
          );
        }
      }

      if (!receivedDone && !receivedError && !controller.signal.aborted) {
        throw new Error("Connection closed before the agent finished responding.");
      }

    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast("Stopped current turn.");
      } else {
        const message = err instanceof Error ? err.message : "Failed to run ACP turn";
        toast.error(message);
        updateTrackTurns(trackId, (prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  isStreaming: false,
                  answerMarkdown: t.answerMarkdown || `Error: ${message}`,
                }
              : t,
          ),
        );
      }
      updateTrackTurns(trackId, (prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, isStreaming: false } : t)),
      );
    } finally {
      const currentEntry = abortControllersRef.current.get(trackId);
      if (currentEntry?.controller === controller) {
        abortControllersRef.current.delete(trackId);
      }
      setPendingPermissions((prev) => {
        if (!(turnId in prev)) return prev;
        const next = { ...prev };
        delete next[turnId];
        return next;
      });
      window.clearInterval(timer);
      updateTrackTurns(trackId, (prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, isStreaming: false } : t)),
      );
    }
  };

  const runPromptRef = React.useRef(runPrompt);
  runPromptRef.current = runPrompt;

  const handleFollowUp = React.useCallback((q: string) => {
    void runPromptRef.current(q);
  }, []);

  const handleResolvePermission = React.useCallback(
    async (turnId: string, requestId: string, optionId: string | null) => {
      setPendingPermissions((prev) => {
        const list = (prev[turnId] ?? []).filter((item) => item.requestId !== requestId);
        const next = { ...prev };
        if (list.length > 0) next[turnId] = list;
        else delete next[turnId];
        return next;
      });
      try {
        const res = await fetch("/api/acp/permission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId, optionId }),
        });
        if (!res.ok) {
          toast.error("Permission request expired.");
        }
      } catch {
        toast.error("Failed to send permission decision.");
      }
    },
    [],
  );

  const stopActiveTurn = () => {
    const entry = activeSessionId ? abortControllersRef.current.get(activeSessionId) : undefined;
    if (entry) {
      entry.controller.abort();
      fetch("/api/acp/abort", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: entry.agentId,
          trackId: activeSessionId,
          cwd: entry.cwd,
        }),
      }).catch(() => {
        // best-effort cancel
      });
      return;
    }
    if (!activeSessionId) return;
    fetch("/api/acp/abort", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentId, trackId: activeSessionId, cwd: effectiveCwd || undefined }),
    }).catch(() => {
      // best-effort cancel
    });
  };

  const stashCurrentInputAsDraft = () => {
    const liveInput = promptInputRef.current;
    const trimmed = liveInput.trim();
    if (!trimmed) {
      if (activeDraftId) {
        setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
        setActiveDraftId(null);
      }
      return;
    }
    if (activeDraftId) {
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === activeDraftId
            ? { ...d, text: liveInput, agentId, updatedAt: "Just now" }
            : d,
        ),
      );
    } else {
      const draftId = `draft-${Date.now()}`;
      setDrafts((prev) => [
        { id: draftId, text: liveInput, agentId, updatedAt: "Just now" },
        ...prev,
      ]);
    }
    promptInputRef.current = "";
    setPromptInput("");
    setActiveDraftId(null);
  };

  const flushTrackDraft = (trackId: string) => {
    if (!trackId) return;
    const liveInput = promptInputRef.current;
    setDraftsByTrack((prev) => {
      if (liveInput.length === 0) {
        if (!(trackId in prev)) return prev;
        const copy = { ...prev };
        delete copy[trackId];
        return copy;
      }
      if (prev[trackId] === liveInput) return prev;
      return { ...prev, [trackId]: liveInput };
    });
  };

  const openNewDraft = () => {
    // If inside an existing track, keep its per-thread draft saved in draftsByTrack and open a fresh composer.
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
      setActiveSessionId(DRAFT_SESSION_ID);
      setActiveDraftId(null);
      promptInputRef.current = "";
      setPromptInput("");
      return;
    }

    const hasInput = promptInputRef.current.trim().length > 0;
    if (hasInput) {
      stashCurrentInputAsDraft();
      setActiveSessionId(DRAFT_SESSION_ID);
      return;
    }

    if (activeDraftId) {
      setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
      setActiveDraftId(null);
    }
  };

  const handleSelectSession = (id: string) => {
    if (id === activeSessionId) return;
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
    } else if (promptInputRef.current.trim().length > 0) {
      stashCurrentInputAsDraft();
    } else {
      if (activeDraftId && !promptInputRef.current.trim()) {
        setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
      }
      setActiveDraftId(null);
    }
    setActiveSessionId(id);
    const nextText = draftsByTrack[id] ?? "";
    promptInputRef.current = nextText;
    setPromptInput(nextText);
  };

  const handleSelectDraft = (id: string) => {
    const target = drafts.find((d) => d.id === id);
    if (!target) return;
    if (activeDraftId === id && !activeSessionId) return;
    if (activeSessionId) {
      flushTrackDraft(activeSessionId);
    } else if (promptInputRef.current.trim().length > 0 && activeDraftId !== id) {
      stashCurrentInputAsDraft();
    }
    setActiveSessionId(DRAFT_SESSION_ID);
    setActiveDraftId(target.id);
    promptInputRef.current = target.text;
    setPromptInput(target.text);
  };

  const handleDeleteDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    if (activeDraftId === id) {
      setActiveDraftId(null);
      promptInputRef.current = "";
      setPromptInput("");
    }
  };

  const handlePromptInputChange = React.useCallback(
    (next: string) => {
      promptInputRef.current = next;
      setPromptInput(next);
      if (activeSessionId) {
        setDraftsByTrack((prev) => {
          if (next.length === 0) {
            if (!(activeSessionId in prev)) return prev;
            const copy = { ...prev };
            delete copy[activeSessionId];
            return copy;
          }
          if (prev[activeSessionId] === next) return prev;
          return { ...prev, [activeSessionId]: next };
        });
        return;
      }
      if (activeDraftId) {
        if (next.trim().length === 0) {
          setDrafts((prev) => prev.filter((d) => d.id !== activeDraftId));
          setActiveDraftId(null);
        } else {
          setDrafts((prev) =>
            prev.map((d) =>
              d.id === activeDraftId ? { ...d, text: next, updatedAt: "Just now" } : d,
            ),
          );
        }
      }
    },
    [activeSessionId, activeDraftId],
  );

  const selectNextActiveSession = (excludingId: string) => {
    const nextSession = sessions.find(
      (s) => s.id !== excludingId && !s.archived && !s.settled && !s.snoozedUntil,
    );
    if (nextSession) {
      setActiveSessionId(nextSession.id);
      setPromptInput(draftsByTrack[nextSession.id] ?? "");
      return;
    }

    setActiveSessionId(DRAFT_SESSION_ID);
    setPromptInput("");
  };

  const onArchiveSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, archived: true, settled: false, snoozedUntil: undefined }
          : s,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    toast("Track archived.");
  };

  const onSettleSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, settled: true, archived: false, snoozedUntil: undefined }
          : s,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    toast("Track settled.");
  };

  const onRestoreSession = (id: string) => {
    if (!sessions.some((s) => s.id === id)) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, archived: false, settled: false, snoozedUntil: undefined } : s)),
    );
    setActiveSessionId(id);
    setPromptInput(draftsByTrack[id] ?? "");
    toast("Track restored.");
  };

  const onRenameSession = (id: string, title: string) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, title, updatedAt: "Just now" } : session,
      ),
    );
    toast.success("Track renamed.");
  };

  const onMoveSessionToProject = (id: string, projectId: string | undefined) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, projectId, updatedAt: "Just now" } : session,
      ),
    );
    const projName = projectId ? projects.find((p) => p.id === projectId)?.name : undefined;
    toast.success(projName ? `Moved track to ${projName}.` : "Removed track from project.");
  };

  // Persist tracks belonging to each project into <project>/.mellon/tracks.json (debounced).
  const loadedProjectPathsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (!hydrated || !activeProject?.path) return;
    const projPath = activeProject.path;
    if (loadedProjectPathsRef.current.has(projPath)) return;
    loadedProjectPathsRef.current.add(projPath);

    fetch(`/api/projects/tracks?path=${encodeURIComponent(projPath)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            sessions?: StudySessionSummary[];
            turnsByTrack?: Record<string, HarnessTurn[]>;
          } | null,
        ) => {
          if (!data?.sessions?.length) return;
          setSessions((prev) => {
            const existingIds = new Set(prev.map((s) => s.id));
            const merged = [...prev];
            for (const s of data.sessions!) {
              if (!s?.id || existingIds.has(s.id)) continue;
              merged.push({ ...s, projectId: activeProject.id });
            }
            return merged;
          });
          if (data.turnsByTrack && typeof data.turnsByTrack === "object") {
            setTurnsByTrack((prev) => {
              const next = { ...prev };
              for (const [tid, list] of Object.entries(data.turnsByTrack!)) {
                if (!(tid in next) && Array.isArray(list)) {
                  next[tid] = list.map((t) => ({ ...t, isStreaming: false }));
                }
              }
              return next;
            });
          }
        },
      )
      .catch(() => {
        // ignore unreadable project tracks file
      });
  }, [hydrated, activeProject]);

  React.useEffect(() => {
    if (!hydrated || projects.length === 0) return;
    if (isStreaming) return;
    const timer = window.setTimeout(() => {
      for (const proj of projects) {
        const projSessions = sessions.filter((s) => s.projectId === proj.id);
        if (projSessions.length === 0) continue;
        const projTurns: Record<string, HarnessTurn[]> = {};
        for (const s of projSessions) {
          projTurns[s.id] = (turnsByTrack[s.id] ?? []).map((t) => ({
            ...t,
            isStreaming: false,
            rawWireEvents: t.rawWireEvents.slice(-50),
          }));
        }
        fetch("/api/projects/tracks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectPath: proj.path,
            sessions: projSessions,
            turnsByTrack: projTurns,
          }),
        }).catch(() => {
          // best-effort disk sync
        });
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [hydrated, projects, sessions, turnsByTrack, isStreaming]);

  const onSnoozeSession = (id: string, until: string) => {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id
          ? { ...session, snoozedUntil: until, archived: false, settled: false }
          : session,
      ),
    );
    if (activeSessionId === id) selectNextActiveSession(id);
    const wakeLabel = new Date(until).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    toast(`Track snoozed until ${wakeLabel}.`);
  };

  const onDeleteSession = (id: string) => {
    const deletedSession = sessions.find((s) => s.id === id);
    const deletedIndex = sessions.findIndex((s) => s.id === id);
    const deletedTurns = turnsByTrack[id];
    const deletedDraft = draftsByTrack[id];
    const wasActive = activeSessionId === id;

    setSessions((prev) => prev.filter((s) => s.id !== id));
    setTurnsByTrack((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDraftsByTrack((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (wasActive) selectNextActiveSession(id);
    toast(deletedSession ? `Deleted "${deletedSession.title}".` : "Track deleted.", {
      duration: 6000,
      action: deletedSession
        ? {
            label: "Undo",
            onClick: () => {
              setSessions((prev) => {
                if (prev.some((s) => s.id === deletedSession.id)) return prev;
                const copy = prev.slice();
                copy.splice(Math.min(Math.max(0, deletedIndex), copy.length), 0, deletedSession);
                return copy;
              });
              if (deletedTurns) {
                setTurnsByTrack((prev) => ({ ...prev, [id]: deletedTurns }));
              }
              if (deletedDraft !== undefined) {
                setDraftsByTrack((prev) => ({ ...prev, [id]: deletedDraft }));
              }
              if (wasActive) setActiveSessionId(id);
            },
          }
        : undefined,
    });
  };

  const handleFeedScroll = React.useCallback(() => {
    const el = feedScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearBottom(distanceFromBottom < 96);
  }, []);

  const scrollToBottom = React.useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = feedScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setIsNearBottom(true);
  }, []);

  const lastTurnTextLength = turns.length > 0 ? turns[turns.length - 1].answerMarkdown.length : 0;
  React.useEffect(() => {
    if (!isNearBottom || turns.length === 0) return;
    const el = feedScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [isNearBottom, turns.length, lastTurnTextLength]);

  React.useEffect(() => {
    setIsNearBottom(true);
  }, [activeSessionId]);

  const exportActiveTrackMarkdown = React.useCallback(() => {
    if (!activeSessionId || turns.length === 0) return;
    const session = sessions.find((s) => s.id === activeSessionId);
    const title = session?.title || "Mellon Study Track";
    const markdown = formatTrackAsMarkdown(title, turns);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = slugifyFilename(title);
    a.href = url;
    a.download = `${slug}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${slug}.md`);
  }, [activeSessionId, sessions, turns]);

  const forkFromTurn = React.useCallback(
    (turnIndex: number) => {
      if (!activeSessionId) return;
      const sourceSession = sessions.find((s) => s.id === activeSessionId);
      const slicedTurns = turns.slice(0, turnIndex + 1).map((t) => ({
        ...t,
        isStreaming: false,
      }));
      if (slicedTurns.length === 0) return;
      const forkId = `track-${Date.now()}`;
      const baseTitle = sourceSession?.title || "Track";
      const forkTitle = baseTitle.endsWith("(fork)") ? baseTitle : `${baseTitle} (fork)`;
      setSessions((prev) => [
        {
          id: forkId,
          title: forkTitle,
          agentId,
          updatedAt: "Just now",
          projectId: sourceSession?.projectId ?? activeProject?.id,
        },
        ...prev,
      ]);
      setTurnsByTrack((prev) => ({ ...prev, [forkId]: slicedTurns }));
      setActiveSessionId(forkId);
      toast.success(`Forked into "${forkTitle}".`);
    },
    [activeSessionId, sessions, turns, agentId, activeProject],
  );

  const handleRecheck = () => {
    probedAgentsRef.current.clear();
    setProbeErrors({});
    refreshAgentStatuses(false);
    toast("Rechecking installed runtimes…");
  };

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).then(
      () => toast.success("Copied command"),
      () => toast.error("Could not copy command"),
    );
  };

  const activeStatus = agentStatuses.find((a) => a.id === agentId);
  const installedRuntimes = agentStatuses.filter((a) => a.installed);
  const activeProbeError = probeErrors[agentId];
  const needsInstall = statusLoaded && !statusError && !activeStatus?.installed;
  const needsAuth =
    statusLoaded &&
    Boolean(activeStatus?.installed) &&
    Boolean(activeProbeError) &&
    /auth|login|sign/i.test(activeProbeError || "");
  const headerRuntime = isHttpAgentId(agentId)
    ? `${httpProviders[agentId].label} · ${httpProviders[agentId].standard}${
        activeModel ? ` · ${activeModel}` : ""
      }`
    : `${ACP_AGENTS[agentId].command}${
        ACP_AGENTS[agentId].args.length ? ` ${ACP_AGENTS[agentId].args.join(" ")}` : ""
      }${activeModel ? ` · ${activeModel}` : ""}`;

  const handleKeybindsChange = React.useCallback((next: KeybindConfig) => {
    setKeybinds(next);
    saveKeybindConfig(next);
  }, []);

  // Global keyboard shortcuts for navigation, built-in actions, and custom shortcuts.
  const keydownHandlerRef = React.useRef<(e: KeyboardEvent) => void>(() => {});
  keydownHandlerRef.current = (e: KeyboardEvent) => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const toggleQuickTheme = () => {
      const root = document.documentElement;
      const nextDark = !root.classList.contains("dark");
      const nextMode = nextDark ? "dark" : "light";
      root.classList.toggle("dark", nextDark);
      root.style.colorScheme = nextMode;
      try {
        window.localStorage.setItem("mellon-theme", nextMode);
      } catch {
        // ignore
      }
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: nextMode }));
      toast(nextDark ? "Switched to dark theme." : "Switched to light theme.");
    };

    const editable = isEditable(e.target);
    const anyOverlayOpen =
      cmdOpen ||
      settingsOpen ||
      usageOpen ||
      inspectorOpen ||
      setupOpen ||
      onboardingOpen ||
      graphOpen ||
      modelPickerOpen ||
      snoozedOpen ||
      notesOpen;

    // 1. Built-in shortcuts (user-configurable)
    if (matchesCombo(e, getEffectiveCombo(keybinds, "commandPalette"))) {
      e.preventDefault();
      setCmdOpen((o) => !o);
      return;
    }
    if (anyOverlayOpen) return;
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleSidebar"))) {
      e.preventDefault();
      setSidebarCollapsed((c) => !c);
      return;
    }
    if (
      matchesCombo(e, getEffectiveCombo(keybinds, "newTrack")) ||
      ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o")
    ) {
      e.preventDefault();
      openNewDraft();
      window.setTimeout(() => promptTextareaRef.current?.focus(), 0);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openSettings"))) {
      e.preventDefault();
      setSettingsOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openUsage"))) {
      e.preventDefault();
      setUsageOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleInspector"))) {
      e.preventDefault();
      setInspectorOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "modelPicker"))) {
      e.preventDefault();
      setModelPickerOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "openSetup"))) {
      e.preventDefault();
      setSetupOpen((o) => !o);
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "cycleLearningMode"))) {
      e.preventDefault();
      setLearningMode((current) => {
        const next =
          LEARNING_MODES_ORDER[
            (LEARNING_MODES_ORDER.indexOf(current) + 1) % LEARNING_MODES_ORDER.length
          ];
        toast(`Mode: /${next}`);
        return next;
      });
      return;
    }
    if (matchesCombo(e, getEffectiveCombo(keybinds, "toggleTheme"))) {
      e.preventDefault();
      toggleQuickTheme();
      return;
    }
    if (
      matchesCombo(e, getEffectiveCombo(keybinds, "focusPrompt")) ||
      (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === "/" && !editable)
    ) {
      e.preventDefault();
      promptTextareaRef.current?.focus();
      return;
    }
    if (
      !editable &&
      (matchesCombo(e, getEffectiveCombo(keybinds, "prevTrack")) ||
        matchesCombo(e, getEffectiveCombo(keybinds, "nextTrack")))
    ) {
      const visibleTracks = sessions.filter((s) => !s.archived && !s.settled && !s.snoozedUntil);
      if (visibleTracks.length === 0) return;
      e.preventDefault();
      const isNext = matchesCombo(e, getEffectiveCombo(keybinds, "nextTrack"));
      const idx = visibleTracks.findIndex((s) => s.id === activeSessionId);
      const delta = isNext ? 1 : -1;
      const nextIdx =
        idx < 0
          ? delta > 0
            ? 0
            : visibleTracks.length - 1
          : (idx + delta + visibleTracks.length) % visibleTracks.length;
      handleSelectSession(visibleTracks[nextIdx].id);
      return;
    }
    if (
      matchesCombo(e, getEffectiveCombo(keybinds, "stopGeneration")) &&
      isStreaming &&
      !editable
    ) {
      e.preventDefault();
      stopActiveTurn();
      return;
    }

    // 2. User-defined custom shortcuts
    for (const custom of keybinds.custom) {
      if (!matchesCombo(e, custom.combo)) continue;
      const hasMod = custom.combo.includes("Mod+") || custom.combo.includes("Alt+");
      if (!hasMod && editable) continue;
      e.preventDefault();
      if (custom.kind === "prompt") {
        void runPrompt(custom.payload);
      } else if (custom.kind === "prefill") {
        handlePromptInputChange(custom.payload);
        window.setTimeout(() => promptTextareaRef.current?.focus(), 0);
      } else if (custom.kind === "mode") {
        const mode = custom.payload as LearningMode;
        if (LEARNING_MODES_ORDER.includes(mode)) {
          setLearningMode(mode);
          toast(`Mode: /${mode}`);
        }
      } else if (custom.kind === "runtime") {
        const targetAgent = custom.payload as AcpAgentId;
        if (ACP_AGENT_IDS.includes(targetAgent)) {
          handleAgentChange(targetAgent);
        }
      }
      return;
    }
  };

  React.useEffect(() => {
    const listener = (e: KeyboardEvent) => keydownHandlerRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <ErrorBoundary>
    <div className="flex h-screen overflow-hidden bg-canvas text-ink">
      <SidebarNav
        sessions={sessions}
        activeSessionId={activeSessionId}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onAddProject={handleAddProject}
        onRemoveProject={handleRemoveProject}
        drafts={drafts}
        draftsByTrack={draftsByTrack}
        activeDraftId={activeDraftId}
        onSelectDraft={handleSelectDraft}
        onDeleteDraft={handleDeleteDraft}
        onSelectSession={handleSelectSession}
        onNewSession={openNewDraft}
        onArchiveSession={onArchiveSession}
        onSettleSession={onSettleSession}
        onRestoreSession={onRestoreSession}
        onRenameSession={onRenameSession}
        onMoveSessionToProject={onMoveSessionToProject}
        onSnoozeSession={onSnoozeSession}
        onDeleteSession={onDeleteSession}
        trackUsage={trackUsage}
        onOpenUsage={() => setUsageOpen(true)}
        onOpenCommandPalette={() => setCmdOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSnoozed={() => setSnoozedOpen(true)}
        onOpenKnowledgeGraph={() => {
          setGraphScope("all");
          setGraphOpen(true);
        }}
        knowledgeNodeCount={knowledgeGraph.nodes.length}
        collapsed={sidebarCollapsed}
        onCollapsedChange={setSidebarCollapsed}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line px-5">
          {turns.length === 0 ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="min-w-0">
                <h1 className="truncate text-[13px] font-medium text-ink">
                  {activeProject ? activeProject.name : "New study track"}
                </h1>
                <p className="truncate text-[11px] text-dim">
                  {learnerProfile.name
                    ? `Learning as ${learnerProfile.name} · /${learningMode}`
                    : `Active learning · /${learningMode}`}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <AgentAvatar agentId={agentId} state={isStreaming ? "working" : "idle"} size="sm" />
              <div className="min-w-0">
                <h1 className="truncate text-[13px] font-medium text-ink">
                  {ACP_AGENTS[agentId].label}
                </h1>
                <p className="truncate font-mono text-[11px] text-dim">{headerRuntime}</p>
              </div>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setGraphScope(turns.length > 0 && activeSessionId ? "track" : "all");
                setGraphOpen(true);
              }}
              title="Open 2D / 3D Knowledge Graph"
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <Network className="h-3.5 w-3.5 text-brand" />
              <span>Graph</span>
              {knowledgeGraph.nodes.length > 0 && (
                <span className="font-mono tabular-nums text-ink">
                  {turns.length > 0 && activeSessionId
                    ? knowledgeGraph.nodes.filter((n) => n.trackIds.includes(activeSessionId)).length
                    : knowledgeGraph.nodes.length}
                </span>
              )}
            </button>
            {sessions.some(
              (s) =>
                s.snoozedUntil &&
                Date.parse(s.snoozedUntil) > Date.now() &&
                !s.archived &&
                !s.settled,
            ) && (
              <button
                type="button"
                onClick={() => setSnoozedOpen(true)}
                title="View snoozed tracks"
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <Clock3 className="h-3.5 w-3.5 text-brand" />
                <span>Snoozed</span>
                <span className="font-mono tabular-nums text-ink">
                  {
                    sessions.filter(
                      (s) =>
                        s.snoozedUntil &&
                        Date.parse(s.snoozedUntil) > Date.now() &&
                        !s.archived &&
                        !s.settled,
                    ).length
                  }
                </span>
              </button>
            )}

            {(() => {
              const isChecking = !statusLoaded || rechecking || probingAgent === agentId;
              const isConnected = !isChecking && Boolean(activeStatus?.installed) && !needsAuth;
              const statusLabel = isChecking
                ? `Checking ${ACP_AGENTS[agentId].shortLabel}…`
                : needsInstall
                  ? `${ACP_AGENTS[agentId].shortLabel} not installed`
                  : needsAuth
                    ? `${ACP_AGENTS[agentId].shortLabel} needs sign-in`
                    : `${ACP_AGENTS[agentId].shortLabel} connected`;
              return (
                <span
                  role="status"
                  aria-label={statusLabel}
                  title={activeStatus?.path ? `${statusLabel} (${activeStatus.path})` : statusLabel}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-panel"
                >
                  <span
                    aria-hidden
                    className={
                      isChecking
                        ? "h-2 w-2 rounded-full bg-brand animate-pulse"
                        : isConnected
                          ? "h-2 w-2 rounded-full bg-ok"
                          : "h-2 w-2 rounded-full bg-danger"
                    }
                  />
                </span>
              );
            })()}
          </div>
        </header>

        {/* Learning feed */}
        <div className="relative min-h-0 flex-1">
          <TurnMinimap turns={turns} scrollRootRef={feedScrollRef} />
          <div ref={feedScrollRef} onScroll={handleFeedScroll} className="h-full overflow-y-auto">
          <div
            className="mx-auto w-full px-6 pt-8 pb-40"
            style={{ maxWidth: "var(--chat-width, 760px)" }}
          >
            {turns.length === 0 ? (
              <div className="flex min-h-[58vh] flex-col">
                <div className="mx-auto mt-[15vh] w-full max-w-[560px] text-center">
                  <h2 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                    {activeProject ? `What should we study in ${activeProject.name}?` : "What should we learn today?"}
                  </h2>
                  {activeProject ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                      <span className="font-mono text-[11px] text-dim">{activeProject.path}</span>
                      {activeProject.files.slice(0, 4).map((f) => (
                        <span
                          key={f.relativePath}
                          className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10.5px] text-dim"
                        >
                          {f.relativePath}
                        </span>
                      ))}
                      {activeProject.files.length > 4 && (
                        <span className="font-mono text-[10.5px] text-dim">
                          +{activeProject.files.length - 4} more
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-[14px] text-dim">
                      Add a project in the sidebar to load AGENTS.md & skills, or start without one
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setOnboardingOpen(true)}
                    className="mt-4 rounded-md border border-line bg-panel px-2.5 py-1.5 text-[11.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                  >
                    {learnerProfile.onboardingCompleted ? "Edit learning profile" : "Take 30s walkthrough"}
                  </button>
                </div>

                {((needsInstall && installedRuntimes.length === 0) || needsAuth) && (
                  <section className="mt-8 rounded-lg border border-line bg-panel p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h3 className="text-[13px] font-semibold text-ink">
                          {needsInstall
                            ? `${ACP_AGENTS[agentId].shortLabel} isn't installed yet`
                            : `${ACP_AGENTS[agentId].shortLabel} needs you to sign in`}
                        </h3>
                        <p className="text-[12.5px] text-dim">
                          {needsInstall
                            ? "Install the CLI below, or switch to a runtime already detected on your machine."
                            : "Run the login command once in your terminal, then click Recheck."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleRecheck}
                        disabled={rechecking}
                        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-canvas"
                      >
                        <RefreshCw className={`h-3 w-3 ${rechecking ? "animate-spin" : ""}`} />
                        <span>Recheck</span>
                      </button>
                    </div>

                    <div className="mt-3 space-y-2 font-mono text-[11.5px]">
                      {needsInstall && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                          <span className="truncate text-ink">{ACP_AGENTS[agentId].installHint}</span>
                          <button
                            type="button"
                            onClick={() => copyCommand(ACP_AGENTS[agentId].installHint)}
                            className="shrink-0 text-dim transition-colors hover:text-ink"
                            aria-label="Copy install command"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                        <span className="truncate text-ink">{ACP_AGENTS[agentId].loginHint}</span>
                        <button
                          type="button"
                          onClick={() => copyCommand(ACP_AGENTS[agentId].loginHint)}
                          className="shrink-0 text-dim transition-colors hover:text-ink"
                          aria-label="Copy login command"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {installedRuntimes.filter((r) => r.id !== agentId).length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px] text-dim">
                        <span>Ready now:</span>
                        {installedRuntimes
                          .filter((r) => r.id !== agentId)
                          .map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => handleAgentChange(r.id)}
                              className="rounded border border-line bg-panel-2 px-2 py-0.5 text-ink transition-colors hover:border-line-strong"
                            >
                              Use {ACP_AGENTS[r.id].shortLabel}
                            </button>
                          ))}
                      </div>
                    )}
                  </section>
                )}

                <section aria-labelledby="starting-points">
                  <h3
                    id="starting-points"
                    className="mb-2 text-[11px] font-medium text-dim"
                  >
                    {learnerProfile.focusTopics.length > 0
                      ? "Tailored to your focus topics"
                      : "Starting points"}
                  </h3>
                  <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
                    {(learnerProfile.focusTopics.length > 0
                      ? learnerProfile.focusTopics.slice(0, 4).map((topic, idx) => {
                          const modes: LearningMode[] = ["explain", "plan", "feynman", "quiz"];
                          const mode = idx === 0 ? learnerProfile.defaultMode : modes[idx % modes.length];
                          const prompt =
                            mode === "plan"
                              ? `/plan Build a 4-step first-principles study roadmap for ${topic}`
                              : mode === "feynman"
                                ? `/feynman Ask me to explain a core concept in ${topic} in plain words and probe my gaps`
                                : mode === "quiz"
                                  ? `/quiz Give me a prediction and transfer drill on ${topic}`
                                  : `/explain Start a Socratic session on the most important mental model in ${topic}`;
                          return { title: topic, prompt, mode };
                        })
                      : STARTER_TOPICS
                    ).map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => runPrompt(item.prompt)}
                        className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-panel-2"
                      >
                        <span className="min-w-0">
                          <span className="block text-[14px] font-medium text-ink">
                            {item.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-dim">
                            {item.prompt}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-dim transition-colors group-hover:text-brand">
                          /{item.mode}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            ) : (
              <div className="space-y-10">
                {turns.map((turn, turnIndex) => (
                  <article key={turn.id} id={`turn-${turn.id}`} className="scroll-mt-6">
                    {/* Prompt */}
                    <div className="flex gap-4 border-b border-line pb-5">
                      <span className="w-10 shrink-0 pt-0.5 text-[11px] font-medium text-dim">
                        You
                      </span>
                      <div className="min-w-0 flex-1">
                        {turn.attachments && turn.attachments.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {turn.attachments.map((attachment, index) => (
                              <span
                                key={`${attachment.name}-${index}`}
                                className="inline-flex max-w-[240px] items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[10.5px] text-dim"
                              >
                                <Paperclip className="h-3 w-3 shrink-0" />
                                <span className="truncate" title={attachment.name}>{attachment.name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-ink">
                          {turn.prompt}
                        </p>
                      </div>
                    </div>

                    {/* Response */}
                    <div className="flex gap-4 pt-5">
                      <div className="w-10 shrink-0 pt-0.5">
                        <AgentAvatar
                          agentId={turn.agentId}
                          state={turn.isStreaming ? "working" : "idle"}
                          size="xs"
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <span className="text-[13px] font-medium text-ink">
                              {ACP_AGENTS[turn.agentId].shortLabel}
                            </span>
                            <span className="font-mono text-[11px] text-dim">
                              {turn.model || ACP_AGENTS[turn.agentId].command} · {turn.sessionMode} · /{turn.learningMode}
                              {turn.usage
                                ? ` · ${formatTokens(turn.usage.totalTokens)} tok${
                                    turn.usage.costUsd > 0 ? ` · ${formatCost(turn.usage.costUsd)}` : ""
                                  }`
                                : ""}
                            </span>
                          </div>
                          {turn.isStreaming ? (
                            <LoadingState label="Working" elapsedSeconds={turn.elapsedSeconds} />
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => void runPrompt(turn.prompt, turn.learningMode)}
                                title={`Retry with ${ACP_AGENTS[agentId].shortLabel}${activeModel ? ` (${activeModel})` : ""}`}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-40"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Retry</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => forkFromTurn(turnIndex)}
                                title="Fork track from this turn"
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                              >
                                <GitFork className="h-3 w-3" />
                                <span>Fork</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <ThinkingTrace
                          steps={turn.thinkingSteps}
                          elapsedSeconds={turn.elapsedSeconds}
                          isStreaming={turn.isStreaming}
                        />

                        <ToolChips tools={turn.toolCalls} />

                        {(pendingPermissions[turn.id] ?? []).map((perm) => (
                          <PermissionApprovalCard
                            key={perm.requestId}
                            request={perm}
                            onResolve={(reqId, optionId) =>
                              void handleResolvePermission(turn.id, reqId, optionId)
                            }
                          />
                        ))}

                        {turn.taskPlan && (
                          <TaskPlan
                            title={turn.taskPlan.title}
                            initialSteps={turn.taskPlan.steps}
                            onRunApprovedStep={(stepTitle) =>
                              runPrompt(`/quiz Run checkpoint for: ${stepTitle}`, "quiz")
                            }
                          />
                        )}

                        <StreamingAnswer
                          markdown={turn.answerMarkdown}
                          sources={turn.sources}
                          followUps={turn.followUps}
                          isStreaming={turn.isStreaming}
                          onFollowUp={handleFollowUp}
                        />

                        {turn.codeSnippet && <CodeBlockDiff snippet={turn.codeSnippet} />}

                        <ContextCards chunks={turn.contextChunks} />

                        {turn.isStreaming && !turn.answerMarkdown && (
                          <p className="text-[13px] text-dim">Waiting for the first token…</p>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Floating transparent prompt bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-6 pb-4 pt-6">
          {!isNearBottom && turns.length > 0 && (
            <div className="pointer-events-auto mb-2 flex justify-center">
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-[11.5px] font-medium text-ink shadow-md transition-colors hover:border-line-strong hover:bg-panel-2"
              >
                <ArrowDown className="h-3.5 w-3.5 text-brand" />
                <span>Jump to latest</span>
              </button>
            </div>
          )}
          <div
            className="pointer-events-auto mx-auto w-full"
            style={{ maxWidth: "var(--chat-width, 760px)" }}
          >
            <PromptBar
              resetKey={activeSessionId || activeDraftId || "new"}
              compactNewThread={turns.length === 0}
              agentId={agentId}
              onAgentChange={handleAgentChange}
              sessionMode={sessionMode}
              onSessionModeChange={setSessionMode}
              learningMode={learningMode}
              onLearningModeChange={setLearningMode}
              isStreaming={isStreaming}
              models={activeModels}
              model={activeModel}
              onModelChange={(m) => setSelectedModels((prev) => ({ ...prev, [agentId]: m }))}
              modelsLoading={probingAgent === agentId}
              modelsLive={liveModels.length > 0}
              efforts={activeEfforts}
              effort={activeEffort}
              onEffortChange={(e) => setSelectedEfforts((prev) => ({ ...prev, [agentId]: e }))}
              value={promptInput}
              onValueChange={handlePromptInputChange}
              valueRef={promptInputRef}
              textareaRef={promptTextareaRef}
              modelPickerOpen={modelPickerOpen}
              onModelPickerOpenChange={setModelPickerOpen}
              agentStatuses={agentStatuses}
              agentSessions={agentSessions}
              selectedModels={selectedModels}
              selectedEfforts={selectedEfforts}
              probeErrors={probeErrors}
              probingAgent={probingAgent}
              onRecheck={handleRecheck}
              onCopyCommand={copyCommand}
              onOpenSettings={() => setSettingsOpen(true)}
              onSelectModelForAgent={(targetAgent, nextModel) =>
                setSelectedModels((prev) => ({ ...prev, [targetAgent]: nextModel }))
              }
              onSelectEffortForAgent={(targetAgent, nextEffort) =>
                setSelectedEfforts((prev) => ({ ...prev, [targetAgent]: nextEffort }))
              }
              onSubmit={(p, attachments) => runPrompt(p, undefined, attachments)}
              onStop={stopActiveTurn}
            />
          </div>
        </div>
        </div>
      </main>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        sessions={sessions}
        turnsByTrack={turnsByTrack}
        hasActiveTurns={turns.length > 0}
        onSelectSession={(trackId, turnId) => {
          handleSelectSession(trackId);
          if (turnId) {
            window.setTimeout(() => {
              document.getElementById(`turn-${turnId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 80);
          }
        }}
        onExportTrack={exportActiveTrackMarkdown}
        onOpenNotes={() => setNotesOpen(true)}
        onOpenKnowledgeGraph={() => {
          setGraphScope(turns.length > 0 && activeSessionId ? "track" : "all");
          setGraphOpen(true);
        }}
        onSelectAgent={handleAgentChange}
        onRunTemplate={(mode, prompt) => {
          setLearningMode(mode);
          runPrompt(prompt, mode);
        }}
        onRecheckRuntimes={handleRecheck}
        onOpenInspector={() => setInspectorOpen(true)}
        onOpenSetup={() => setSetupOpen(true)}
        onOpenUsage={() => setUsageOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSnoozed={() => setSnoozedOpen(true)}
        snoozedCount={
          sessions.filter(
            (s) =>
              s.snoozedUntil &&
              Date.parse(s.snoozedUntil) > Date.now() &&
              !s.archived &&
              !s.settled,
          ).length
        }
        onNewTrack={openNewDraft}
      />

      <SnoozedDialog
        open={snoozedOpen}
        onOpenChange={setSnoozedOpen}
        sessions={sessions.filter(
          (s) =>
            s.snoozedUntil &&
            Date.parse(s.snoozedUntil) > Date.now() &&
            !s.archived &&
            !s.settled,
        )}
        onWakeSession={onRestoreSession}
        onRescheduleSession={onSnoozeSession}
        onDeleteSession={onDeleteSession}
      />

      <NotesDrawer
        open={notesOpen}
        onOpenChange={setNotesOpen}
        projectPath={activeProject?.path}
      />

      <OnboardingModal
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
        profile={learnerProfile}
        agentId={agentId}
        agentStatuses={agentStatuses}
        onComplete={(nextProfile) => {
          setShowCalibration(false);
          handleLearnerProfileChange(nextProfile);
          toast.success("Learner profile & tutoring prompt saved.");
        }}
        onOpenRuntimeSettings={() => setSettingsOpen(true)}
      />

      <KnowledgeGraphDialog
        open={graphOpen}
        onOpenChange={setGraphOpen}
        graph={knowledgeGraph}
        initialScope={graphScope}
        activeTrackId={activeSessionId}
        sessions={sessions}
        onUpdateGraph={handleUpdateKnowledgeGraph}
        onJumpToTurn={(trackId, turnId) => {
          handleSelectSession(trackId);
          if (turnId) {
            window.setTimeout(() => {
              document
                .getElementById(`turn-${turnId}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 80);
          }
        }}
        onStudyConcept={(mode, prompt) => {
          setLearningMode(mode);
          void runPrompt(prompt, mode);
        }}
      />

      <AcpInspectorDrawer
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        wireEvents={allWireEvents}
        agentStatuses={agentStatuses}
        cwd={effectiveCwd}
      />

      <SetupModal
        open={setupOpen}
        onOpenChange={(nextOpen) => {
          setSetupOpen(nextOpen);
          if (!nextOpen) setShowCalibration(false);
        }}
        agentId={agentId}
        onAgentChange={handleAgentChange}
        agentStatuses={agentStatuses}
        models={activeModels}
        model={activeModel || ""}
        onModelChange={(model) =>
          setSelectedModels((current) => ({ ...current, [agentId]: model }))
        }
        effort={activeEffort || ""}
        efforts={activeEfforts}
        onEffortChange={(effort) =>
          setSelectedEfforts((current) => ({ ...current, [agentId]: effort }))
        }
        rechecking={rechecking}
        onRecheck={handleRecheck}
        onCopyCommand={copyCommand}
        onComplete={(answers) => {
          setShowCalibration(false);
          if (answers.recall === "Quick quiz") setLearningMode("quiz");
          else if (answers.recall === "Teach-back") setLearningMode("feynman");
          else if (answers.recall === "Mini build") setLearningMode("code");
          else if (answers.depth === "Build with me") setLearningMode("code");
          toast.success(
            `Study setup saved${answers.depth ? ` · ${answers.depth}` : ""}${answers.recall ? ` · ${answers.recall}` : ""}`,
          );
        }}
      />

      <UsageDialog
        open={usageOpen}
        onOpenChange={setUsageOpen}
        turnsByTrack={turnsByTrack}
        activeTrackId={activeSessionId}
        agentStatuses={agentStatuses}
        onRefresh={handleRecheck}
      />

      <SettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        agentStatuses={agentStatuses}
        probeErrors={probeErrors}
        handleRecheck={handleRecheck}
        copyCommand={copyCommand}
        agentSessions={agentSessions}
        selectedModels={selectedModels}
        selectedEfforts={selectedEfforts}
        onSelectedModelsChange={(m) => setSelectedModels(m)}
        onSelectedEffortsChange={(e) => setSelectedEfforts(e)}
        httpProviders={httpProviders}
        onHttpProviderChange={handleHttpProviderChange}
        onProbeHttpProvider={probeHttpProvider}
        keybinds={keybinds}
        onKeybindsChange={handleKeybindsChange}
        learnerProfile={learnerProfile}
        onLearnerProfileChange={handleLearnerProfileChange}
        onReplayWalkthrough={() => setOnboardingOpen(true)}
        onOpenUsage={() => setUsageOpen(true)}
        onOpenInspector={() => setInspectorOpen(true)}
      />
    </div>
    </ErrorBoundary>
  );
}
