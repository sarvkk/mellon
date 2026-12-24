"use client";

import * as React from "react";
import {DEFAULT_LEARNER_PROFILE, loadLearnerProfile, saveLearnerProfile, type LearnerProfile} from "@/lib/learner-profile";
import {EMPTY_KNOWLEDGE_GRAPH, loadKnowledgeGraph, saveKnowledgeGraph, type KnowledgeGraphData} from "@/lib/knowledge-graph";
import {DEFAULT_HTTP_PROVIDERS, HTTP_PROVIDERS_STORAGE_KEY, stripProviderApiKeys, type HttpProviderConfig, type HttpProviderId} from "@/lib/llm/providers";
import {loadKeybindConfig, DEFAULT_KEYBIND_CONFIG, saveKeybindConfig, type KeybindConfig} from "@/lib/keybinds";
import {PROJECTS_STORAGE_KEY, ACTIVE_PROJECT_STORAGE_KEY, type ProjectSummary} from "@/lib/projects";
import {toast} from "sonner";
import type {LearningMode} from "@/lib/acp/protocol";

/**
 * Extracted from page.tsx: learner profile, knowledge graph, HTTP providers, keybinds,
 * and projects state management with server sync.
 */
export interface UseWorkspaceStateOptions {
  onDefaultModeChange?: (mode: LearningMode) => void;
  onHttpProviderModelChange?: (id: HttpProviderId, model: string) => void;
  onProbeCacheReset?: () => void;
}

export function useWorkspaceState(options: UseWorkspaceStateOptions = {}) {
  const optionsRef = React.useRef(options);
  optionsRef.current = options;
  const [learnerProfile, setLearnerProfile] = React.useState<LearnerProfile>(DEFAULT_LEARNER_PROFILE);
  const [profileLoaded, setProfileLoaded] = React.useState(false);
  const [knowledgeGraph, setKnowledgeGraph] = React.useState<KnowledgeGraphData>(EMPTY_KNOWLEDGE_GRAPH);
  const [httpProviders, setHttpProviders] = React.useState<Record<HttpProviderId, HttpProviderConfig>>(DEFAULT_HTTP_PROVIDERS);
  const [keybinds, setKeybinds] = React.useState<KeybindConfig>(DEFAULT_KEYBIND_CONFIG);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = React.useState<string | null>(null);
  const httpProvidersRef = React.useRef(httpProviders);
  httpProvidersRef.current = httpProviders;
  const secretTimersRef = React.useRef<Partial<Record<HttpProviderId, ReturnType<typeof setTimeout>>>>({});

  const syncProviderSecret = React.useCallback((id: HttpProviderId, apiKey: string) => {
    const existing = secretTimersRef.current[id];
    if (existing) clearTimeout(existing);
    secretTimersRef.current[id] = setTimeout(() => {
      void fetch("/api/secrets", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({providerId: id, apiKey}),
      }).catch(() => {});
    }, 350);
  }, []);

  React.useEffect(() => {
    return () => {
      for (const timer of Object.values(secretTimersRef.current)) {
        if (timer) clearTimeout(timer);
      }
    };
  }, []);

  // Load from local storage on mount
  React.useEffect(() => {
    try {
      const rawProviders = window.localStorage.getItem(HTTP_PROVIDERS_STORAGE_KEY);
      if (rawProviders) {
        const parsed = JSON.parse(rawProviders) as Partial<Record<HttpProviderId, Partial<HttpProviderConfig>>>;
        const loaded: Record<HttpProviderId, HttpProviderConfig> = {
          local: {...DEFAULT_HTTP_PROVIDERS.local, ...parsed.local},
          api: {...DEFAULT_HTTP_PROVIDERS.api, ...parsed.api},
        };
        // Migrate legacy localStorage keys into the server-side keychain.
        for (const id of ["local", "api"] as HttpProviderId[]) {
          const legacyKey = loaded[id].apiKey?.trim();
          if (legacyKey) {
            void fetch("/api/secrets", {
              method: "POST",
              headers: {"Content-Type": "application/json"},
              body: JSON.stringify({providerId: id, apiKey: legacyKey}),
            }).catch(() => {});
          }
        }
        const sanitized = stripProviderApiKeys(loaded);
        try {
          window.localStorage.setItem(HTTP_PROVIDERS_STORAGE_KEY, JSON.stringify(sanitized));
        } catch {
          // ignore
        }
        setHttpProviders({...loaded, ...sanitized});
      }
    } catch {
      // ignore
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
      // ignore
    }

    setKeybinds(loadKeybindConfig());
    const localProfile = loadLearnerProfile();
    setLearnerProfile(localProfile);
    if (localProfile.defaultMode) optionsRef.current.onDefaultModeChange?.(localProfile.defaultMode);
    setKnowledgeGraph(loadKnowledgeGraph());

    // Server sync
    let cancelled = false;
    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: {profile?: LearnerProfile | null} | null) => {
        if (cancelled) return;
        if (data?.profile) {
          setLearnerProfile(data.profile);
          saveLearnerProfile(data.profile);
          if (data.profile.defaultMode) optionsRef.current.onDefaultModeChange?.(data.profile.defaultMode);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProfileLoaded(true);
      });

    fetch("/api/knowledge-graph")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: {graph?: KnowledgeGraphData} | null) => {
        if (data?.graph && Array.isArray(data.graph.nodes) && data.graph.nodes.length > 0) {
          setKnowledgeGraph(data.graph);
          saveKnowledgeGraph(data.graph);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const handleLearnerProfileChange = React.useCallback((next: LearnerProfile) => {
    const updated = {...next, updatedAt: new Date().toISOString()};
    setLearnerProfile(updated);
    saveLearnerProfile(updated);
    if (updated.defaultMode) optionsRef.current.onDefaultModeChange?.(updated.defaultMode);
    fetch("/api/profile", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({profile: updated}),
    }).catch(() => {});
  }, []);

  const handleUpdateKnowledgeGraph = React.useCallback((next: KnowledgeGraphData) => {
    setKnowledgeGraph(next);
    saveKnowledgeGraph(next);
    fetch("/api/knowledge-graph", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({graph: next}),
    }).catch(() => {});
  }, []);

  const handleHttpProviderChange = React.useCallback(
    (id: HttpProviderId, next: HttpProviderConfig) => {
      const previousKey = httpProvidersRef.current[id]?.apiKey ?? "";
      const nextKey = next.apiKey ?? "";
      setHttpProviders((prev) => {
        const updated = {...prev, [id]: next};
        try {
          window.localStorage.setItem(
            HTTP_PROVIDERS_STORAGE_KEY,
            JSON.stringify(stripProviderApiKeys(updated)),
          );
        } catch {
          // ignore
        }
        return updated;
      });
      if (nextKey !== previousKey) {
        syncProviderSecret(id, nextKey);
      }
      if (next.customModel?.trim()) {
        optionsRef.current.onHttpProviderModelChange?.(id, next.customModel.trim());
      }
    },
    [syncProviderSecret],
  );

  const handleKeybindsChange = React.useCallback((next: KeybindConfig) => {
    setKeybinds(next);
    saveKeybindConfig(next);
  }, []);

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
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({path: dirPath}),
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
      optionsRef.current.onProbeCacheReset?.();
      toast.success(
        `Project ${entry.name} added${entry.files.length ? ` · ${entry.files.length} docs/skills` : ""}`,
      );
    },
    [projects, persistProjects],
  );

  const handleSelectProject = React.useCallback(
    (id: string | null) => {
      persistProjects(projects, id);
      optionsRef.current.onProbeCacheReset?.();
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

  return {
    learnerProfile,
    profileLoaded,
    setLearnerProfile,
    handleLearnerProfileChange,
    knowledgeGraph,
    setKnowledgeGraph,
    handleUpdateKnowledgeGraph,
    httpProviders,
    setHttpProviders,
    handleHttpProviderChange,
    keybinds,
    setKeybinds,
    handleKeybindsChange,
    projects,
    setProjects,
    activeProjectId,
    setActiveProjectId,
    persistProjects,
    handleAddProject,
    handleSelectProject,
    handleRemoveProject,
  };
}
