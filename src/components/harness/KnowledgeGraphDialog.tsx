"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  Crosshair,
  Expand,
  Eye,
  Filter,
  GitFork,
  Layers,
  Link2,
  ListChecks,
  MessagesSquare,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useReviewBatch } from "./useReviewBatch";
import { cn } from "@/lib/utils";
import dynamic from "next/dynamic";
import NumberFlow from "@number-flow/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  FSRS_RATING_OPTIONS,
  MASTERY_COLOR_VARS,
  canonicalEdgeKey,
  ensureNodeFsrs,
  evidenceLabel,
  getNodePrimaryPrompt,
  getNodeRetrievability,
  gradeConceptInGraph,
  reviewQueue,
  slugifyConceptId,
  type ConceptEdge,
  type ConceptNode,
  type ConceptRelation,
  type FsrsRating,
  type KnowledgeGraphData,
  type MasteryLevel,
} from "@/lib/knowledge-graph";
import {
  computeDownstreamUnlockCounts,
  computeFrontierIds,
  computeNeighborhood,
  findBlockingPath,
  type NeighborhoodDirection,
} from "@/lib/knowledge-graph-analytics";
import { computeCalibrationStats } from "@/lib/learner-memory";
import { patchUrlNavState, readUrlNavState } from "@/lib/url-nav-state";
import { toast } from "sonner";
import type {
  GraphOverlayMode,
  KnowledgeGraphCanvasHandle,
} from "@/components/harness/KnowledgeGraphCanvas";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import type { LearningMode } from "@/lib/acp/protocol";

const KnowledgeGraphCanvas = dynamic(
  () => import("@/components/harness/KnowledgeGraphCanvas").then((mod) => mod.KnowledgeGraphCanvas),
  { ssr: false },
);

const MASTERY_LABELS: Record<MasteryLevel, string> = {
  mastered: "Mastered",
  practiced: "Practiced",
  introduced: "Introduced",
  gap: "Gap",
};

const MASTERY_ORDER: MasteryLevel[] = ["mastered", "practiced", "introduced", "gap"];

const RELATION_LABELS: Record<ConceptRelation, string> = {
  prerequisite: "Prerequisite of",
  part_of: "Part of",
  relates_to: "Relates to",
  contrasts_with: "Contrasts with",
};

function getNextExercisePrompt(node: ConceptNode): string {
  const latest = node.evidence.at(-1);
  if (latest?.outcome === "recalled") {
    return `Apply ${node.label} to a new example and explain where it could fail.`;
  }
  return getNodePrimaryPrompt(node).question;
}

function buildEdgePracticePrompt(
  source: ConceptNode,
  target: ConceptNode,
  relation: ConceptRelation,
): { mode: LearningMode; prompt: string } {
  if (relation === "prerequisite") {
    return {
      mode: "quiz",
      prompt: `/quiz Explain why "${source.label}" is a prerequisite for "${target.label}". Ask me what breaks in "${target.label}" if "${source.label}" is violated, one question at a time.`,
    };
  }
  if (relation === "contrasts_with") {
    return {
      mode: "feynman",
      prompt: `/feynman Let me contrast "${source.label}" and "${target.label}" in plain language, and challenge me with an edge case where choosing the wrong one fails.`,
    };
  }
  if (relation === "part_of") {
    return {
      mode: "quiz",
      prompt: `/quiz Test my mental model of how "${source.label}" fits inside "${target.label}" and what happens if that piece is removed.`,
    };
  }
  return {
    mode: "feynman",
    prompt: `/feynman Let me explain the connection between "${source.label}" and "${target.label}" and probe my understanding for hidden assumptions.`,
  };
}

export function KnowledgeGraphDialog({
  open,
  onOpenChange,
  graph,
  projectId,
  onReview,
  initialScope = "all",
  initialConceptId = null,
  activeTrackId,
  sessions,
  onUpdateGraph,
  onJumpToTurn,
  onStudyConcept,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  graph: KnowledgeGraphData;
  projectId?: string;
  onReview: () => void;
  initialScope?: "track" | "all";
  initialConceptId?: string | null;
  activeTrackId: string;
  sessions: StudySessionSummary[];
  onUpdateGraph: (next: KnowledgeGraphData) => void;
  onJumpToTurn: (trackId: string, turnId?: string) => void;
  onStudyConcept: (mode: LearningMode, prompt: string) => void;
}) {
  const canvasRef = React.useRef<KnowledgeGraphCanvasHandle | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const queueScrollRef = React.useRef<HTMLDivElement | null>(null);

  const [scope, setScope] = React.useState<"track" | "all">(
    () => readUrlNavState().graphScope ?? initialScope,
  );
  const [viewMode, setViewMode] = React.useState<"2d" | "3d" | "queue">(
    () => readUrlNavState().graphView ?? "2d",
  );
  const [expanded, setExpanded] = React.useState(false);
  const [inspectorOpen, setInspectorOpen] = React.useState(true);
  const [graphView, setGraphView] = React.useState<"all" | "neighborhood">("all");
  const [neighborhoodHops, setNeighborhoodHops] = React.useState<1 | 2 | 3>(1);
  const [neighborhoodDir, setNeighborhoodDir] = React.useState<NeighborhoodDirection>("both");
  const [overlayMode, setOverlayMode] = React.useState<GraphOverlayMode>("none");
  const [masteryFilter, setMasteryFilter] = React.useState<"all" | "due" | MasteryLevel>(
    () => readUrlNavState().graphMastery ?? "all",
  );
  const [query, setQuery] = React.useState("");
  const [isolateSearch, setIsolateSearch] = React.useState(false);
  const [searchMatchIdx, setSearchMatchIdx] = React.useState(-1);
  const [selectedId, setSelectedId] = React.useState<string | null>(initialConceptId);
  const [selectedEdge, setSelectedEdge] = React.useState<ConceptEdge | null>(null);
  const pendingFocusIdRef = React.useRef<string | null>(null);

  type HistoryState = { items: string[]; index: number };
  type HistoryAction =
    | { type: "push"; id: string }
    | { type: "reset"; id?: string }
    | { type: "step"; delta: number };

  const [historyState, dispatchHistory] = React.useReducer(
    (state: HistoryState, action: HistoryAction): HistoryState => {
      if (action.type === "reset") {
        return action.id ? { items: [action.id], index: 0 } : { items: [], index: -1 };
      }
      if (action.type === "push") {
        const base = state.items.slice(0, state.index + 1);
        if (base.at(-1) === action.id) return state;
        const next = [...base, action.id].slice(-30);
        return { items: next, index: next.length - 1 };
      }
      const nextIdx = Math.max(0, Math.min(state.items.length - 1, state.index + action.delta));
      return { ...state, index: nextIdx };
    },
    { items: [], index: -1 },
  );
  const [addingOpen, setAddingOpen] = React.useState(false);
  const [newLabel, setNewLabel] = React.useState("");
  const [newSummary, setNewSummary] = React.useState("");
  const [linkingOpen, setLinkingOpen] = React.useState(false);
  const [linkTargetId, setLinkTargetId] = React.useState("");
  const [linkRelation, setLinkRelation] = React.useState<ConceptRelation>("prerequisite");
  const [connectionsOpen, setConnectionsOpen] = React.useState(true);
  const [seenInOpen, setSeenInOpen] = React.useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [isSelectedPinned, setIsSelectedPinned] = React.useState(false);

  const startConceptPractice = React.useCallback(
    (mode: LearningMode, prompt: string) => {
      onOpenChange(false);
      onStudyConcept(mode, prompt);
    },
    [onOpenChange, onStudyConcept],
  );

  const selectConcept = React.useCallback(
    (id: string | null, opts?: { focus?: boolean; recordHistory?: boolean }) => {
      setSelectedEdge(null);
      setSelectedId(id);
      if (id) {
        setInspectorOpen(true);
        if (opts?.recordHistory !== false) {
          dispatchHistory({ type: "push", id });
        }
        if (opts?.focus) {
          if (canvasRef.current) {
            window.requestAnimationFrame(() => canvasRef.current?.focusNode(id));
          } else {
            pendingFocusIdRef.current = id;
          }
        }
      }
    },
    [],
  );

  React.useEffect(() => {
    if (open) {
      const fromUrl = readUrlNavState();
      if (fromUrl.graphScope) {
        setScope(fromUrl.graphScope === "track" && activeTrackId ? "track" : "all");
      } else {
        setScope(initialScope === "track" && activeTrackId ? "track" : "all");
      }
      if (fromUrl.graphView) setViewMode(fromUrl.graphView);
      if (fromUrl.graphMastery) setMasteryFilter(fromUrl.graphMastery);
      if (initialConceptId) {
        setSelectedId(initialConceptId);
        setSelectedEdge(null);
        setInspectorOpen(true);
        dispatchHistory({ type: "reset", id: initialConceptId });
        pendingFocusIdRef.current = initialConceptId;
      } else {
        // Start in neutral overview instead of implicitly dimming the graph
        setSelectedId(null);
        setSelectedEdge(null);
        dispatchHistory({ type: "reset" });
      }
    } else {
      setConfirmDeleteId(null);
      setLinkingOpen(false);
      setSelectedEdge(null);
      pendingFocusIdRef.current = null;
    }
  }, [open, initialScope, activeTrackId, initialConceptId]);

  React.useEffect(() => {
    if (!open) return;
    patchUrlNavState({
      panel: "graph",
      graphView: viewMode,
      graphMastery: masteryFilter,
      graphScope: scope,
    });
  }, [open, viewMode, masteryFilter, scope]);

  React.useEffect(() => {
    setConfirmDeleteId(null);
    setLinkingOpen(false);
    setIsSelectedPinned(selectedId ? Boolean(canvasRef.current?.isNodePinned(selectedId)) : false);
  }, [selectedId]);

  const { scoped, due: dueConcepts, triage } = React.useMemo(
    () => reviewQueue(graph, projectId, scope === "track" ? activeTrackId : undefined),
    [graph, projectId, scope, activeTrackId],
  );
  const triagePlan = useReviewBatch(triage, projectId, scope === "track");
  const baseNodes = scoped.nodes;
  const scopedEdges = scoped.edges;
  const calibration = React.useMemo(() => computeCalibrationStats(scoped), [scoped]);

  const dueIdSet = React.useMemo(() => new Set(dueConcepts.map((n) => n.id)), [dueConcepts]);
  const frontierIdSet = React.useMemo(
    () => computeFrontierIds(baseNodes, scopedEdges, dueIdSet),
    [baseNodes, scopedEdges, dueIdSet],
  );
  const blindSpotIdSet = React.useMemo(
    () => new Set(calibration.blindSpots.map((b) => b.conceptId)),
    [calibration.blindSpots],
  );
  const unlockCounts = React.useMemo(
    () => computeDownstreamUnlockCounts(baseNodes, scopedEdges),
    [baseNodes, scopedEdges],
  );

  // Mastery filter applies cleanly; search spotlights by default without destroying layout
  const masteryFilteredNodes = React.useMemo(() => {
    if (masteryFilter === "due") return baseNodes.filter((n) => dueIdSet.has(n.id));
    if (masteryFilter !== "all") return baseNodes.filter((n) => n.mastery === masteryFilter);
    return baseNodes;
  }, [baseNodes, masteryFilter, dueIdSet]);

  const trimmedQuery = query.trim().toLowerCase();

  const searchMatches = React.useMemo(() => {
    if (!trimmedQuery) return [] as ConceptNode[];
    return masteryFilteredNodes.filter(
      (n) =>
        n.label.toLowerCase().includes(trimmedQuery) ||
        n.summary.toLowerCase().includes(trimmedQuery),
    );
  }, [masteryFilteredNodes, trimmedQuery]);

  const searchMatchIds = React.useMemo(
    () => (trimmedQuery ? new Set(searchMatches.map((n) => n.id)) : null),
    [trimmedQuery, searchMatches],
  );

  React.useEffect(() => {
    setSearchMatchIdx(-1);
  }, [trimmedQuery]);

  // Queue view always filters by search; Graph view spotlights unless Isolate is toggled on
  const scopedNodes = React.useMemo(() => {
    if (trimmedQuery && (viewMode === "queue" || isolateSearch)) {
      return searchMatches;
    }
    return masteryFilteredNodes;
  }, [trimmedQuery, viewMode, isolateSearch, searchMatches, masteryFilteredNodes]);

  const nodeById = React.useMemo(() => {
    const map = new Map<string, ConceptNode>();
    for (const n of baseNodes) map.set(n.id, n);
    return map;
  }, [baseNodes]);

  // Never implicitly select scopedNodes[0] — allow clean neutral overview!
  const selectedNode: ConceptNode | null = React.useMemo(() => {
    if (!selectedId) return null;
    return nodeById.get(selectedId) ?? null;
  }, [selectedId, nodeById]);

  const neighborhood = React.useMemo(() => {
    if (!selectedNode) return null;
    return computeNeighborhood(selectedNode.id, scopedEdges, {
      hops: graphView === "neighborhood" ? neighborhoodHops : 1,
      direction: graphView === "neighborhood" ? neighborhoodDir : "both",
    });
  }, [selectedNode, scopedEdges, graphView, neighborhoodHops, neighborhoodDir]);

  const blockingPath = React.useMemo(() => {
    if (!selectedNode) return null;
    return findBlockingPath(selectedNode.id, baseNodes, scopedEdges, dueIdSet);
  }, [selectedNode, baseNodes, scopedEdges, dueIdSet]);

  const visibleNodes = React.useMemo(() => {
    if (graphView !== "neighborhood" || !neighborhood) return scopedNodes;
    return scopedNodes.filter((node) => neighborhood.nodeIds.has(node.id));
  }, [graphView, neighborhood, scopedNodes]);

  const visibleEdges = React.useMemo(() => {
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    if (graphView !== "neighborhood" || !neighborhood) {
      return scopedEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));
    }
    return scopedEdges.filter(
      (edge) =>
        visibleIds.has(edge.source) &&
        visibleIds.has(edge.target) &&
        neighborhood.subgraphEdgeKeys.has(canonicalEdgeKey(edge.source, edge.target, edge.relation)),
    );
  }, [graphView, neighborhood, visibleNodes, scopedEdges]);

  const selectedLinks = React.useMemo(() => {
    if (!selectedNode) {
      return {
        incoming: [] as Array<{ node: ConceptNode; edge: ConceptEdge }>,
        outgoing: [] as Array<{ node: ConceptNode; edge: ConceptEdge }>,
      };
    }
    const incoming: Array<{ node: ConceptNode; edge: ConceptEdge }> = [];
    const outgoing: Array<{ node: ConceptNode; edge: ConceptEdge }> = [];
    for (const edge of scopedEdges) {
      if (edge.target === selectedNode.id) {
        const src = nodeById.get(edge.source);
        if (src) incoming.push({ node: src, edge });
      }
      if (edge.source === selectedNode.id) {
        const dst = nodeById.get(edge.target);
        if (dst) outgoing.push({ node: dst, edge });
      }
    }
    return { incoming, outgoing };
  }, [selectedNode, scopedEdges, nodeById]);

  const studyQueue = React.useMemo(() => {
    const prereqMap = new Map<string, string[]>();
    for (const edge of scopedEdges) {
      if (edge.relation === "prerequisite") {
        const list = prereqMap.get(edge.target) ?? [];
        list.push(edge.source);
        prereqMap.set(edge.target, list);
      }
    }
    const score = (node: ConceptNode): { rank: number; reason: string } => {
      if (node.mastery === "gap") return { rank: 0, reason: "Gap to resolve" };
      if (dueIdSet.has(node.id)) return { rank: 1, reason: "Due for active recall" };
      if (node.mastery === "introduced") {
        const prereqs = prereqMap.get(node.id) ?? [];
        const allPrereqsReady = prereqs.every((pid) => {
          const p = nodeById.get(pid);
          return p && (p.mastery === "practiced" || p.mastery === "mastered");
        });
        return allPrereqsReady
          ? { rank: 2, reason: prereqs.length ? "Prerequisites ready" : "Ready to practice" }
          : { rank: 3, reason: "Has unmastered prerequisites" };
      }
      if (node.mastery === "practiced") return { rank: 4, reason: "Ready for transfer check" };
      return { rank: 5, reason: "Mastered" };
    };
    return scopedNodes
      .map((node) => ({ node, ...score(node) }))
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (unlockCounts.get(b.node.id) ?? 0) - (unlockCounts.get(a.node.id) ?? 0) ||
          (b.node.updatedAt ?? "").localeCompare(a.node.updatedAt ?? ""),
      );
  }, [scopedNodes, scopedEdges, dueIdSet, nodeById, unlockCounts]);

  const queueVirtualizer = useVirtualizer({
    count: viewMode === "queue" ? studyQueue.length : 0,
    getScrollElement: () => queueScrollRef.current,
    estimateSize: () => 68,
    overscan: 8,
  });

  const stepSearchMatch = React.useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      const nextIdx =
        searchMatchIdx < 0
          ? delta >= 0
            ? 0
            : searchMatches.length - 1
          : (searchMatchIdx + delta + searchMatches.length) % searchMatches.length;
      setSearchMatchIdx(nextIdx);
      const hit = searchMatches[nextIdx];
      if (hit) selectConcept(hit.id, { focus: true });
    },
    [searchMatches, searchMatchIdx, selectConcept],
  );

  const navigateHistory = React.useCallback(
    (delta: number) => {
      const nextIdx = historyState.index + delta;
      if (nextIdx < 0 || nextIdx >= historyState.items.length) return;
      dispatchHistory({ type: "step", delta });
      const id = historyState.items[nextIdx];
      if (id && nodeById.has(id)) {
        selectConcept(id, { focus: true, recordHistory: false });
      }
    },
    [historyState, nodeById, selectConcept],
  );

  // Dialog keyboard navigation (preserves Escape closing cleanly when neutral)
  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const isInput =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      Boolean(target?.isContentEditable);

    if (e.key === "/" && !isInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }

    if (e.key === "Escape") {
      if (target === searchInputRef.current && query.trim().length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
        setIsolateSearch(false);
        return;
      }
      // Preserve single-Escape closing in Queue mode; in 2D/3D clear selection first.
      if (viewMode !== "queue") {
        if (selectedEdge) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedEdge(null);
          return;
        }
        if (selectedId) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedId(null);
          return;
        }
      }
      // Otherwise let Base UI Dialog close cleanly on Escape.
      return;
    }

    if (isInput || e.metaKey || e.ctrlKey) return;

    if (e.key.toLowerCase() === "f" && viewMode !== "queue") {
      e.preventDefault();
      canvasRef.current?.fitView();
    } else if (e.key === "[" && historyState.index > 0) {
      e.preventDefault();
      navigateHistory(-1);
    } else if (e.key === "]" && historyState.index < historyState.items.length - 1) {
      e.preventDefault();
      navigateHistory(1);
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowUp") && selectedNode) {
      const targetLink = selectedLinks.incoming[0];
      if (targetLink) {
        e.preventDefault();
        selectConcept(targetLink.node.id, { focus: true });
      }
    } else if ((e.key === "ArrowRight" || e.key === "ArrowDown") && selectedNode) {
      const targetLink = selectedLinks.outgoing[0];
      if (targetLink) {
        e.preventDefault();
        selectConcept(targetLink.node.id, { focus: true });
      }
    }
  };

  const setNodeMastery = (id: string, mastery: MasteryLevel) => {
    onUpdateGraph({
      ...graph,
      updatedAt: new Date().toISOString(),
      nodes: graph.nodes.map((n) =>
        n.id === id
          ? { ...n, mastery, manualOverride: true, updatedAt: new Date().toISOString() }
          : n,
      ),
    });
  };

  const unlockNodeMastery = (id: string) => {
    onUpdateGraph({
      ...graph,
      updatedAt: new Date().toISOString(),
      nodes: graph.nodes.map((n) =>
        n.id === id
          ? { ...n, manualOverride: false, updatedAt: new Date().toISOString() }
          : n,
      ),
    });
    toast.success("Returned mastery to automatic FSRS tracking");
  };

  const quickRateNode = (id: string, rating: FsrsRating) => {
    const result = gradeConceptInGraph(graph, { conceptId: id, rating, projectId });
    if (!result.updatedNode) return;
    onUpdateGraph(result.graph);
    const meta = FSRS_RATING_OPTIONS.find((opt) => opt.rating === rating);
    const label = meta?.toastLabel ?? String(rating);
    if (result.knockedOutIds.length > 0) {
      toast.success(
        `Self-graded ${result.updatedNode.label} as ${label}. Refreshed ${result.knockedOutIds.length} due prerequisite${result.knockedOutIds.length === 1 ? "" : "s"}.`,
      );
    } else {
      toast.success(`Rated ${result.updatedNode.label}: ${label}`);
    }
  };

  const deleteNode = (id: string) => {
    onUpdateGraph({
      ...graph,
      updatedAt: new Date().toISOString(),
      nodes: graph.nodes.filter((n) => n.id !== id),
      edges: graph.edges.filter((e) => e.source !== id && e.target !== id),
    });
    if (selectedId === id) setSelectedId(null);
  };

  const deleteEdge = (edge: ConceptEdge) => {
    const keyToDelete = canonicalEdgeKey(edge.source, edge.target, edge.relation);
    onUpdateGraph({
      ...graph,
      updatedAt: new Date().toISOString(),
      edges: graph.edges.filter(
        (e) => canonicalEdgeKey(e.source, e.target, e.relation) !== keyToDelete,
      ),
    });
    if (
      selectedEdge &&
      canonicalEdgeKey(selectedEdge.source, selectedEdge.target, selectedEdge.relation) ===
        keyToDelete
    ) {
      setSelectedEdge(null);
    }
    toast.success("Removed connection");
  };

  const handleAddConcept = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    const id = slugifyConceptId(label);
    const now = new Date().toISOString();
    const exists = graph.nodes.some((n) => n.id === id);
    const nextNodes = exists
      ? graph.nodes.map((n) =>
          n.id === id
            ? {
                ...n,
                projectIds: projectId ? [...new Set([...n.projectIds, projectId])] : n.projectIds,
                summary: newSummary.trim() || n.summary,
                updatedAt: now,
              }
            : n,
        )
      : [
          ...graph.nodes,
          {
            id,
            label,
            summary: newSummary.trim(),
            mastery: "introduced" as MasteryLevel,
            trackIds: activeTrackId ? [activeTrackId] : [],
            projectIds: projectId ? [projectId] : [],
            evidence: [],
            updatedAt: now,
          },
        ];
    onUpdateGraph({ ...graph, updatedAt: now, nodes: nextNodes });
    selectConcept(id, { focus: true });
    setNewLabel("");
    setNewSummary("");
    setAddingOpen(false);
  };

  const handleAddEdge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode || !linkTargetId || linkTargetId === selectedNode.id) return;
    const now = new Date().toISOString();
    const candidateKey = canonicalEdgeKey(selectedNode.id, linkTargetId, linkRelation);
    const alreadyExists = graph.edges.some(
      (edge) => canonicalEdgeKey(edge.source, edge.target, edge.relation) === candidateKey,
    );
    if (!alreadyExists) {
      onUpdateGraph({
        ...graph,
        updatedAt: now,
        edges: [
          ...graph.edges,
          {
            source: selectedNode.id,
            target: linkTargetId,
            relation: linkRelation,
            trackIds: activeTrackId ? [activeTrackId] : [],
            weight: 1,
          },
        ],
      });
    }
    setLinkTargetId("");
    setLinkingOpen(false);
  };

  const counts = React.useMemo(() => {
    return {
      total: baseNodes.length,
      mastered: baseNodes.filter((n) => n.mastery === "mastered").length,
      practiced: baseNodes.filter((n) => n.mastery === "practiced").length,
      introduced: baseNodes.filter((n) => n.mastery === "introduced").length,
      gap: baseNodes.filter((n) => n.mastery === "gap").length,
      due: dueConcepts.length,
    };
  }, [baseNodes, dueConcepts.length]);

  const linkableNodes = React.useMemo(
    () => baseNodes.filter((n) => n.id !== selectedNode?.id),
    [baseNodes, selectedNode],
  );

  const selectedEdgeKey = selectedEdge
    ? canonicalEdgeKey(selectedEdge.source, selectedEdge.target, selectedEdge.relation)
    : null;

  const selectedEdgeSource = selectedEdge ? nodeById.get(selectedEdge.source) ?? null : null;
  const selectedEdgeTarget = selectedEdge ? nodeById.get(selectedEdge.target) ?? null : null;

  const showInspector = inspectorOpen;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        onKeyDown={handleDialogKeyDown}
        className={cn(
          "flex flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink transition-[max-width,height] duration-200 ease-out",
          expanded
            ? "h-[94dvh] max-w-[min(97vw,1680px)] sm:max-w-[min(97vw,1680px)]"
            : "h-[min(790px,89vh)] max-w-[1160px] sm:max-w-[1160px]",
        )}
      >
        <DialogHeader className="shrink-0 border-b border-line px-4 py-2.5 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Share2 className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.75} aria-hidden />
                <span>Knowledge Graph</span>
                <span className="text-[11px] font-normal tabular-nums text-dim">
                  {counts.total}
                </span>
              </DialogTitle>
              <DialogDescription className="sr-only">
                Explore concept dependencies in 2D and 3D, find prerequisite blockers, and launch targeted recall drills.
              </DialogDescription>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {counts.due > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (scope === "track") {
                      startConceptPractice(
                        "quiz",
                        `/quiz Ask one question at a time about ${JSON.stringify(triagePlan.targets.map((t) => t.label))}. Check recall before transfer.`,
                      );
                    } else onReview();
                  }}
                  className="border-brand/40 bg-brand-soft/45 text-ink hover:bg-brand-soft"
                >
                  <Clock3 className="h-3 w-3 text-brand" aria-hidden />
                  {triagePlan.paused ? "Resume review" : "Review"} ({counts.due} due)
                </Button>
              )}

              {activeTrackId && (
                <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5 text-[11px]">
                  <button
                    type="button"
                    aria-pressed={scope === "track"}
                    onClick={() => setScope("track")}
                    className={cn(
                      "rounded-md px-2 py-0.5 transition-colors",
                      scope === "track"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    This track
                  </button>
                  <button
                    type="button"
                    aria-pressed={scope === "all"}
                    onClick={() => setScope("all")}
                    className={cn(
                      "rounded-md px-2 py-0.5 transition-colors",
                      scope === "all"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {projectId ? "This project" : "All knowledge"}
                  </button>
                </div>
              )}

              <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5 text-[11px]">
                {(
                  [
                    { id: "2d", label: "2D", Icon: Layers },
                    { id: "3d", label: "3D", Icon: Box },
                    { id: "queue", label: "Study queue", Icon: ListChecks },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={viewMode === id}
                    onClick={() => setViewMode(id)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors",
                      viewMode === id
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    <Icon className="h-3 w-3" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? "Compact graph window" : "Expand graph to full workspace"}
                title={expanded ? "Compact window" : "Full workspace"}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:text-ink"
              >
                {expanded ? (
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Expand className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>

              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                aria-label={showInspector ? "Hide inspector panel" : "Show inspector panel"}
                title={showInspector ? "Hide inspector" : "Show inspector"}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-line bg-canvas text-dim transition-colors hover:text-ink"
              >
                {showInspector ? (
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                ["all", ...(counts.due > 0 ? (["due"] as const) : []), ...MASTERY_ORDER] as const
              ).map((level) => {
                const active = masteryFilter === level;
                const count =
                  level === "all"
                    ? counts.total
                    : level === "due"
                      ? counts.due
                      : counts[level];
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMasteryFilter(level)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-colors",
                      active
                        ? "border-line-strong bg-panel-2 font-medium text-ink"
                        : "border-transparent bg-canvas/60 text-dim hover:border-line hover:text-ink",
                    )}
                  >
                    {level === "due" ? (
                      <Clock3 className="h-2.5 w-2.5 text-brand" aria-hidden />
                    ) : level !== "all" ? (
                      <span
                        aria-hidden
                        className={cn(
                          "h-2 w-2",
                          level === "gap" ? "rotate-45" : "rounded-full",
                        )}
                        style={{ backgroundColor: MASTERY_COLOR_VARS[level] }}
                      />
                    ) : null}
                    <span>
                      {level === "all" ? "All" : level === "due" ? "Due" : MASTERY_LABELS[level]}
                    </span>
                    <span className="text-[10px] tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}

              {viewMode !== "queue" && (
                <div className="ml-1 flex items-center gap-1 border-l border-line pl-2">
                  <button
                    type="button"
                    aria-pressed={overlayMode === "blockers"}
                    onClick={() =>
                      setOverlayMode((m) => (m === "blockers" ? "none" : "blockers"))
                    }
                    title="Highlight gaps, due concepts, and upstream prerequisite blockers"
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors",
                      overlayMode === "blockers"
                        ? "border-danger/50 bg-danger/12 font-medium text-danger"
                        : "border-transparent text-dim hover:border-line hover:text-ink",
                    )}
                  >
                    <AlertTriangle className="h-2.5 w-2.5" aria-hidden />
                    <span>Blockers</span>
                  </button>
                  {frontierIdSet.size > 0 && (
                    <button
                      type="button"
                      aria-pressed={overlayMode === "frontier"}
                      onClick={() =>
                        setOverlayMode((m) => (m === "frontier" ? "none" : "frontier"))
                      }
                      title="Highlight Knowledge Frontier concepts ready to learn next"
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors",
                        overlayMode === "frontier"
                          ? "border-ok/50 bg-ok/12 font-medium text-ok"
                          : "border-transparent text-dim hover:border-line hover:text-ink",
                      )}
                    >
                      <Sparkles className="h-2.5 w-2.5" aria-hidden />
                      <span>Frontier</span>
                      <span className="tabular-nums opacity-80">{frontierIdSet.size}</span>
                    </button>
                  )}
                  {blindSpotIdSet.size > 0 && (
                    <button
                      type="button"
                      aria-pressed={overlayMode === "blindspots"}
                      onClick={() =>
                        setOverlayMode((m) => (m === "blindspots" ? "none" : "blindspots"))
                      }
                      title="Highlight overconfident blind spots (high-confidence misses)"
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors",
                        overlayMode === "blindspots"
                          ? "border-danger/50 bg-danger/12 font-medium text-danger"
                          : "border-transparent text-dim hover:border-line hover:text-ink",
                      )}
                    >
                      <Eye className="h-2.5 w-2.5" aria-hidden />
                      <span>Blind spots</span>
                      <span className="tabular-nums opacity-80">{blindSpotIdSet.size}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {viewMode !== "queue" && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={graphView === "neighborhood"}
                    disabled={!selectedNode}
                    onClick={() =>
                      setGraphView((v) => (v === "neighborhood" ? "all" : "neighborhood"))
                    }
                    title="Focus selected concept and its connected neighborhood"
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors disabled:opacity-40",
                      graphView === "neighborhood"
                        ? "border-brand/50 bg-brand-soft font-medium text-ink"
                        : "border-line bg-canvas text-dim hover:text-ink",
                    )}
                  >
                    <GitFork className="h-3 w-3" aria-hidden />
                    <span>Neighborhood</span>
                  </button>
                  {graphView === "neighborhood" && selectedNode && (
                    <>
                      <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[10px]">
                        {([1, 2, 3] as const).map((h) => (
                          <button
                            key={h}
                            type="button"
                            aria-pressed={neighborhoodHops === h}
                            onClick={() => setNeighborhoodHops(h)}
                            className={cn(
                              "rounded px-1.5 py-0.5 tabular-nums transition-colors",
                              neighborhoodHops === h
                                ? "bg-panel-2 font-medium text-ink"
                                : "text-dim hover:text-ink",
                            )}
                          >
                            {h}h
                          </button>
                        ))}
                      </div>
                      <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[10px]">
                        {(
                          [
                            { id: "both", label: "All" },
                            { id: "upstream", label: "Prereqs" },
                            { id: "downstream", label: "Unlocks" },
                          ] as const
                        ).map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={neighborhoodDir === id}
                            onClick={() => setNeighborhoodDir(id)}
                            className={cn(
                              "rounded px-1.5 py-0.5 transition-colors",
                              neighborhoodDir === id
                                ? "bg-panel-2 font-medium text-ink"
                                : "text-dim hover:text-ink",
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1">
                <span className="relative w-36 sm:w-44">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-dim"
                    aria-hidden
                  />
                  <Input
                    ref={searchInputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && searchMatches.length > 0) {
                        e.preventDefault();
                        stepSearchMatch(e.shiftKey ? -1 : 1);
                      }
                    }}
                    aria-label="Filter concepts"
                    placeholder="Spotlight ( / )"
                    className="h-7 border-line bg-canvas pr-6 pl-7 text-[11.5px] text-ink"
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setQuery("");
                        setIsolateSearch(false);
                      }}
                      className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-dim hover:text-ink"
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  )}
                </span>
                {trimmedQuery && viewMode !== "queue" && (
                  <div className="flex items-center gap-0.5 text-[10.5px] tabular-nums text-dim">
                    <span className="px-1">
                      {searchMatches.length === 0
                        ? "0"
                        : searchMatchIdx < 0
                          ? `${searchMatches.length}`
                          : `${Math.min(searchMatchIdx + 1, searchMatches.length)}/${searchMatches.length}`}
                    </span>
                    {searchMatches.length > 0 && (
                      <>
                        <button
                          type="button"
                          aria-label="Previous search match"
                          onClick={() => stepSearchMatch(-1)}
                          className="inline-flex h-6 w-5 items-center justify-center rounded border border-line bg-canvas hover:text-ink"
                        >
                          <ChevronLeft className="h-3 w-3" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label="Next search match"
                          onClick={() => stepSearchMatch(1)}
                          className="inline-flex h-6 w-5 items-center justify-center rounded border border-line bg-canvas hover:text-ink"
                        >
                          <ChevronRight className="h-3 w-3" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-pressed={isolateSearch}
                          onClick={() => setIsolateSearch((v) => !v)}
                          title="Isolate only matching concepts"
                          className={cn(
                            "inline-flex h-6 items-center gap-1 rounded border px-1.5 transition-colors",
                            isolateSearch
                              ? "border-brand/50 bg-brand-soft font-medium text-ink"
                              : "border-line bg-canvas text-dim hover:text-ink",
                          )}
                        >
                          <Filter className="h-2.5 w-2.5" aria-hidden />
                          <span>Isolate</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <Button
                type="button"
                size="xs"
                variant={addingOpen ? "accent" : "outline"}
                onClick={() => setAddingOpen((o) => !o)}
              >
                <Plus className="h-3 w-3" aria-hidden />
                Add
              </Button>
            </div>
          </div>

          {addingOpen && (
            <form
              onSubmit={handleAddConcept}
              className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-canvas p-2"
            >
              <label className="grid flex-1 gap-1 text-xs text-dim">
                Concept name
                <Input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="KV cache"
                  className="h-7 flex-1 border-line bg-panel text-xs text-ink"
                />
              </label>
              <label className="grid flex-[1.5] gap-1 text-xs text-dim">
                Summary (optional)
                <Input
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="What should you remember?"
                  className="h-7 border-line bg-panel text-xs text-ink"
                />
              </label>
              <Button type="submit" size="xs" variant="accent">
                Save
              </Button>
            </form>
          )}
        </DialogHeader>

        <div
          className={cn(
            "grid min-h-0 flex-1 grid-cols-1",
            showInspector
              ? "grid-rows-[minmax(180px,50%)_minmax(160px,1fr)] md:grid-cols-[1fr_328px] md:grid-rows-1"
              : "grid-rows-1",
          )}
        >
          <div
            className={cn(
              "relative min-h-0 overflow-hidden",
              showInspector && "border-b border-line md:border-r md:border-b-0",
            )}
          >
            {scopedNodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <Share2 className="h-7 w-7 text-dim/60" strokeWidth={1.75} />
                <p className="mt-2.5 text-[13.5px] font-medium text-ink">
                  {baseNodes.length === 0
                    ? "Your knowledge graph is empty"
                    : "No concepts match this view"}
                </p>
                <p className="mt-1 max-w-sm text-[12px] text-dim">
                  Concepts appear automatically after tutoring turns, teach-backs, and quizzes — or
                  add one manually above.
                </p>
              </div>
            ) : viewMode === "queue" ? (
              <div ref={queueScrollRef} className="h-full overflow-y-auto bg-canvas p-4">
                {calibration.sampleCount > 0 && (
                  <div className="mb-3 rounded-lg border border-line bg-panel p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[12px] font-semibold text-ink">
                          Confidence accuracy{" "}
                          <span className="tabular-nums text-ink">
                            <NumberFlow value={calibration.calibrationScore ?? 0} suffix="%" />
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-dim">
                          {calibration.sampleCount} calibrated check
                          {calibration.sampleCount === 1 ? "" : "s"}
                          {calibration.overconfidencePct !== null
                            ? `, ${calibration.overconfidencePct}% high-confidence misses`
                            : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[10px] tabular-nums">
                        {calibration.buckets
                          .filter((b) => b.count > 0)
                          .map((b) => (
                            <span
                              key={b.level}
                              className="rounded border border-line bg-canvas px-1.5 py-0.5 text-dim"
                              title={`Expected ~${b.expectedPct}%, actual ${b.actualPct}% (${b.passedCount}/${b.count})`}
                            >
                              {b.label}: <strong className="text-ink">{b.actualPct}%</strong>
                            </span>
                          ))}
                      </div>
                    </div>
                    {calibration.blindSpots.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2 text-[11px]">
                        <span className="font-medium text-danger">Overconfident blind spots:</span>
                        {calibration.blindSpots.slice(0, 3).map((spot) => (
                          <button
                            key={spot.conceptId}
                            type="button"
                            onClick={() => selectConcept(spot.conceptId)}
                            className="rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 text-[10.5px] font-medium text-danger transition-colors hover:bg-danger/20"
                          >
                            {spot.label} ({spot.overconfidentMisses})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {triagePlan.targets.length > 0 && (
                  <div className="mb-3 rounded-lg border border-brand/25 bg-brand-soft/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[12.5px] font-semibold text-ink">
                          {triagePlan.totalDue} due, {triagePlan.targets.length}{" "}
                          {triagePlan.targets.length === 1 ? "question" : "questions"} in this batch
                        </p>
                        {triagePlan.eliminatedByFire > 0 && (
                          <p className="mt-1 text-xs text-dim">
                            Passing these checks can refresh {triagePlan.eliminatedByFire}{" "}
                            prerequisites.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Virtualized study queue rows for 5,000+ node smoothness */}
                <div
                  className="relative w-full"
                  style={{ height: `${queueVirtualizer.getTotalSize()}px` }}
                >
                  {queueVirtualizer.getVirtualItems().map((vRow) => {
                    const entry = studyQueue[vRow.index];
                    if (!entry) return null;
                    const { node, reason } = entry;
                    const isSelected = selectedNode?.id === node.id;
                    const retr = Math.round(getNodeRetrievability(node) * 100);
                    const unlocks = unlockCounts.get(node.id) ?? 0;
                    return (
                      <div
                        key={node.id}
                        data-index={vRow.index}
                        ref={queueVirtualizer.measureElement}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          transform: `translateY(${vRow.start}px)`,
                        }}
                        className="pb-1.5"
                      >
                        <div
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-colors",
                            isSelected
                              ? "border-line-strong bg-panel-2"
                              : "border-line bg-panel hover:border-line-strong",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => selectConcept(node.id)}
                            aria-pressed={isSelected}
                            className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-brand"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  "h-2 w-2 shrink-0",
                                  node.mastery === "gap" ? "rotate-45" : "rounded-full",
                                )}
                                style={{ backgroundColor: MASTERY_COLOR_VARS[node.mastery] }}
                              />
                              <span className="truncate text-[13px] font-medium text-ink">
                                {node.label}
                              </span>
                              <span className="shrink-0 text-[11px] tabular-nums text-dim">
                                {retr}% recall probability
                              </span>
                              {unlocks > 0 && (
                                <span className="shrink-0 rounded bg-panel-2 px-1.5 py-px text-[10px] tabular-nums text-dim">
                                  unlocks {unlocks}
                                </span>
                              )}
                              <span className="shrink-0 text-[11px] text-dim">{reason}</span>
                            </div>
                            {node.summary && (
                              <p className="mt-1 line-clamp-1 text-[11.5px] text-dim">
                                {node.summary}
                              </p>
                            )}
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                startConceptPractice(
                                  "quiz",
                                  `/quiz ${getNextExercisePrompt(node)}`,
                                )
                              }
                            >
                              Quiz
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                startConceptPractice(
                                  "feynman",
                                  `/feynman Let me explain ${node.label} in plain words and probe my mental model.`,
                                )
                              }
                            >
                              Teach-back
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {triagePlan.frontier.length > 0 && (
                  <div className="mt-4 rounded-lg border border-line bg-panel/70 p-3">
                    <div className="text-xs font-medium text-dim">
                      Knowledge Frontier — ready to advance
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {triagePlan.frontier.map((item) => (
                        <button
                          key={item.conceptId}
                          type="button"
                          onClick={() => selectConcept(item.conceptId)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11.5px] text-ink transition-colors hover:border-brand hover:bg-brand-soft/40"
                        >
                          <span className="font-medium">{item.label}</span>
                          {item.prerequisiteCount > 0 && (
                            <span className="text-[10px] text-dim">
                              {item.prerequisiteCount} prereq
                              {item.prerequisiteCount === 1 ? "" : "s"} met
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <KnowledgeGraphCanvas
                canvasRef={canvasRef}
                nodes={visibleNodes}
                edges={visibleEdges}
                mode={viewMode}
                selectedId={selectedNode?.id ?? null}
                selectedEdgeKey={selectedEdgeKey}
                dueIds={dueIdSet}
                frontierIds={frontierIdSet}
                blindSpotIds={blindSpotIdSet}
                searchMatchIds={searchMatchIds}
                overlayMode={overlayMode}
                blockingPath={overlayMode === "blockers" ? blockingPath : null}
                neighborhood={neighborhood}
                onSelectNode={(id) => selectConcept(id)}
                onSelectEdge={(edge) => {
                  setSelectedEdge(edge);
                  if (edge) setInspectorOpen(true);
                }}
                onSelectedPinnedChange={setIsSelectedPinned}
                onRequest2dFallback={() => setViewMode("2d")}
                onReady={() => {
                  const target = pendingFocusIdRef.current;
                  if (target) {
                    pendingFocusIdRef.current = null;
                    window.requestAnimationFrame(() => canvasRef.current?.focusNode(target));
                  }
                }}
              />
            )}
          </div>

          {showInspector && (
            <aside className="flex min-h-0 flex-col bg-panel-2/25">
              {selectedEdge && selectedEdgeSource && selectedEdgeTarget ? (
                <div className="flex min-h-0 flex-1 flex-col justify-between p-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10.5px] font-medium uppercase tracking-wide text-dim">
                          Connection
                        </span>
                        <h3 className="mt-0.5 text-[13.5px] font-semibold text-ink">
                          {RELATION_LABELS[selectedEdge.relation]}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedEdge(null)}
                        aria-label="Close connection details"
                        className="rounded p-1 text-dim hover:bg-panel-2 hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-line bg-canvas/80 p-3 text-xs">
                      <button
                        type="button"
                        onClick={() => selectConcept(selectedEdgeSource.id, { focus: true })}
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-panel-2"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: MASTERY_COLOR_VARS[selectedEdgeSource.mastery],
                          }}
                        />
                        <span className="truncate font-medium text-ink">
                          {selectedEdgeSource.label}
                        </span>
                      </button>
                      <div className="pl-2 text-[10.5px] text-dim">
                        ↓ {selectedEdge.relation.replace("_", " ")} (weight {selectedEdge.weight})
                      </div>
                      <button
                        type="button"
                        onClick={() => selectConcept(selectedEdgeTarget.id, { focus: true })}
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-panel-2"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: MASTERY_COLOR_VARS[selectedEdgeTarget.mastery],
                          }}
                        />
                        <span className="truncate font-medium text-ink">
                          {selectedEdgeTarget.label}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-line pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      className="w-full text-xs"
                      onClick={() => {
                        const drill = buildEdgePracticePrompt(
                          selectedEdgeSource,
                          selectedEdgeTarget,
                          selectedEdge.relation,
                        );
                        startConceptPractice(drill.mode, drill.prompt);
                      }}
                    >
                      Practice this connection
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="w-full text-danger hover:bg-danger/10 hover:text-danger"
                      onClick={() => deleteEdge(selectedEdge)}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden />
                      Remove connection
                    </Button>
                  </div>
                </div>
              ) : selectedNode ? (
                <>
                  <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          {historyState.items.length > 1 && (
                            <div className="mr-1 flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={historyState.index <= 0}
                                onClick={() => navigateHistory(-1)}
                                aria-label="Previous concept in history"
                                title="Back ( [ )"
                                className="inline-flex h-5 w-5 items-center justify-center rounded text-dim hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                              >
                                <ArrowLeft className="h-3 w-3" aria-hidden />
                              </button>
                              <button
                                type="button"
                                disabled={historyState.index >= historyState.items.length - 1}
                                onClick={() => navigateHistory(1)}
                                aria-label="Next concept in history"
                                title="Forward ( ] )"
                                className="inline-flex h-5 w-5 items-center justify-center rounded text-dim hover:bg-panel-2 hover:text-ink disabled:opacity-30"
                              >
                                <ArrowRight className="h-3 w-3" aria-hidden />
                              </button>
                            </div>
                          )}
                          <h3 className="truncate text-[14px] font-semibold text-ink">
                            {selectedNode.label}
                          </h3>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-dim">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={cn(
                                "h-2 w-2",
                                selectedNode.mastery === "gap" ? "rotate-45" : "rounded-full",
                              )}
                              style={{ backgroundColor: MASTERY_COLOR_VARS[selectedNode.mastery] }}
                            />
                            <span>{MASTERY_LABELS[selectedNode.mastery]}</span>
                          </span>
                          {dueIdSet.has(selectedNode.id) && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand-soft px-2 py-px text-[10px] font-medium text-ink">
                              <Clock3 className="h-2.5 w-2.5 text-brand" aria-hidden />
                              Due
                            </span>
                          )}
                          {frontierIdSet.has(selectedNode.id) && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-ok/35 bg-ok/10 px-2 py-px text-[10px] font-medium text-ok">
                              <Sparkles className="h-2.5 w-2.5" aria-hidden />
                              Frontier
                            </span>
                          )}
                          {(unlockCounts.get(selectedNode.id) ?? 0) > 0 && (
                            <span className="rounded-full border border-line bg-canvas px-2 py-px text-[10px] tabular-nums text-dim">
                              Unlocks {unlockCounts.get(selectedNode.id)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        {viewMode !== "queue" && (
                          <>
                            <button
                              type="button"
                              onClick={() => canvasRef.current?.focusNode(selectedNode.id)}
                              title="Center camera on concept"
                              aria-label={`Center camera on ${selectedNode.label}`}
                              className="rounded p-1 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                            >
                              <Crosshair className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            {viewMode === "2d" && (
                              <button
                                type="button"
                                onClick={() => {
                                  const pinned = canvasRef.current?.togglePinNode(selectedNode.id);
                                  setIsSelectedPinned(Boolean(pinned));
                                }}
                                title={isSelectedPinned ? "Unpin position" : "Pin position"}
                                aria-label={
                                  isSelectedPinned
                                    ? `Unpin ${selectedNode.label}`
                                    : `Pin ${selectedNode.label}`
                                }
                                className={cn(
                                  "rounded p-1 transition-colors hover:bg-panel-2",
                                  isSelectedPinned ? "text-brand" : "text-dim hover:text-ink",
                                )}
                              >
                                {isSelectedPinned ? (
                                  <PinOff className="h-3.5 w-3.5" aria-hidden />
                                ) : (
                                  <Pin className="h-3.5 w-3.5" aria-hidden />
                                )}
                              </button>
                            )}
                          </>
                        )}
                        {confirmDeleteId === selectedNode.id ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                deleteNode(selectedNode.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-danger/15 px-1.5 py-0.5 text-[10.5px] font-medium text-danger hover:bg-danger/25"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[10.5px] text-dim hover:bg-panel-2 hover:text-ink"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedNode.id)}
                            title="Delete concept"
                            aria-label={`Delete ${selectedNode.label}`}
                            className="shrink-0 rounded p-1 text-dim transition-colors hover:bg-danger/10 hover:text-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* "What's blocking me?" remediation chain card */}
                    {blockingPath && blockingPath.rootBlockerId && blockingPath.shortestChain.length > 1 && (
                      <div className="space-y-2 rounded-lg border border-danger/30 bg-danger/8 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-danger">
                            <AlertTriangle className="h-3 w-3" aria-hidden />
                            Blocked by {blockingPath.blockerIds.size} prerequisite
                            {blockingPath.blockerIds.size === 1 ? "" : "s"}
                          </span>
                          {(() => {
                            const root = nodeById.get(blockingPath.rootBlockerId!);
                            return root ? (
                              <button
                                type="button"
                                onClick={() =>
                                  startConceptPractice("quiz", `/quiz ${getNextExercisePrompt(root)}`)
                                }
                                className="rounded bg-danger/15 px-2 py-0.5 text-[10.5px] font-medium text-danger hover:bg-danger/25"
                              >
                                Fix root
                              </button>
                            ) : null;
                          })()}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-[11px]">
                          {blockingPath.shortestChain.map((cid, idx) => {
                            const item = nodeById.get(cid);
                            if (!item) return null;
                            const isCurrent = cid === selectedNode.id;
                            return (
                              <React.Fragment key={cid}>
                                {idx > 0 && <span className="text-dim">→</span>}
                                <button
                                  type="button"
                                  disabled={isCurrent}
                                  onClick={() => selectConcept(cid, { focus: true })}
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-left transition-colors",
                                    isCurrent
                                      ? "font-medium text-ink"
                                      : "bg-panel text-ink underline-offset-2 hover:bg-panel-2 hover:underline",
                                  )}
                                >
                                  {item.label}
                                </button>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <StudyEvidence node={selectedNode} />
                    {selectedNode.summary && (
                      <p className="rounded-md border border-line bg-canvas/70 px-3 py-2 text-[12px] leading-relaxed text-ink">
                        {selectedNode.summary}
                      </p>
                    )}

                    {(() => {
                      const fsrs = ensureNodeFsrs(selectedNode);
                      const retrPct = Math.round(getNodeRetrievability(selectedNode) * 100);
                      const targetMatch = triagePlan.targets.find(
                        (t) => t.conceptId === selectedNode.id,
                      );
                      return (
                        <div className="space-y-2 rounded-lg border border-line bg-canvas/70 p-2.5">
                          <div className="flex items-center justify-between text-xs font-medium text-dim">
                            <span>Self-grade recall</span>
                            <span className="tabular-nums text-ink">
                              <NumberFlow value={retrPct} suffix="%" /> recall
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-center text-[10.5px] tabular-nums">
                            <div className="rounded border border-line bg-panel px-1.5 py-1">
                              <div className="text-[9.5px] text-dim">Stability</div>
                              <div className="text-ink">{fsrs.stability.toFixed(1)}d</div>
                            </div>
                            <div className="rounded border border-line bg-panel px-1.5 py-1">
                              <div className="text-[9.5px] text-dim">Difficulty</div>
                              <div className="text-ink">{fsrs.difficulty.toFixed(1)}</div>
                            </div>
                            <div className="rounded border border-line bg-panel px-1.5 py-1">
                              <div className="text-[9.5px] text-dim">Reps / Gap</div>
                              <div className="text-ink">
                                {fsrs.reps}/{fsrs.lapses}
                              </div>
                            </div>
                          </div>
                          {targetMatch && targetMatch.knocksOutIds.length > 0 && (
                            <p className="text-[11px] text-brand">
                              FIRe: passing refreshes {targetMatch.knocksOutIds.length} due
                              prerequisite{targetMatch.knocksOutIds.length === 1 ? "" : "s"}.
                            </p>
                          )}
                          <div className="grid grid-cols-4 gap-1 pt-0.5">
                            {FSRS_RATING_OPTIONS.map((opt) => (
                              <button
                                key={opt.rating}
                                type="button"
                                onClick={() => quickRateNode(selectedNode.id, opt.rating)}
                                aria-label={`Rate ${selectedNode.label} as ${opt.label} (${opt.sublabel})`}
                                title={opt.sublabel}
                                className={cn(
                                  "rounded border border-line bg-panel px-1.5 py-1 text-[10.5px] font-medium text-ink transition-colors",
                                  opt.rating === 1
                                    ? "hover:border-danger/60 hover:bg-danger/10"
                                    : opt.rating === 4
                                      ? "hover:border-ok/60 hover:bg-ok/10"
                                      : "hover:border-brand hover:bg-brand-soft/50",
                                )}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-medium text-dim">
                        <span>Mastery</span>
                        {selectedNode.manualOverride && (
                          <button
                            type="button"
                            onClick={() => unlockNodeMastery(selectedNode.id)}
                            title="Return to automatic FSRS mastery tracking"
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-normal text-brand hover:bg-brand-soft/40"
                          >
                            <Unlock className="h-2.5 w-2.5" aria-hidden />
                            <span>Manual · Reset to auto</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-4 rounded-lg border border-line bg-canvas p-0.5 text-[10.5px]">
                        {MASTERY_ORDER.map((lvl) => {
                          const active = selectedNode.mastery === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setNodeMastery(selectedNode.id, lvl)}
                              className={cn(
                                "flex items-center justify-center gap-1 rounded-md py-1 transition-colors",
                                active
                                  ? "bg-panel-2 font-medium text-ink"
                                  : "text-dim hover:text-ink",
                              )}
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "h-1.5 w-1.5 shrink-0",
                                  lvl === "gap" ? "rotate-45" : "rounded-full",
                                )}
                                style={{ backgroundColor: MASTERY_COLOR_VARS[lvl] }}
                              />
                              <span className="truncate">{MASTERY_LABELS[lvl]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1 border-t border-line/70 pt-2.5">
                      <div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-expanded={connectionsOpen}
                            onClick={() => setConnectionsOpen((v) => !v)}
                            className="flex flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] font-medium text-dim transition-colors hover:bg-ink/[0.045] hover:text-ink"
                          >
                            <span className="flex-1 truncate">Connections</span>
                            <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-dim/80">
                              <span>
                                {selectedLinks.incoming.length + selectedLinks.outgoing.length}
                              </span>
                              <ChevronRight
                                className={cn(
                                  "h-3 w-3 text-dim/70 transition-transform duration-150 motion-reduce:transition-none",
                                  connectionsOpen && "rotate-90",
                                )}
                                aria-hidden
                              />
                            </span>
                          </button>
                          {linkableNodes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setConnectionsOpen(true);
                                setLinkingOpen((o) => !o);
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] text-brand transition-colors hover:bg-brand-soft/40"
                            >
                              <Link2 className="h-3 w-3" aria-hidden />
                              <span>{linkingOpen ? "Cancel" : "Link"}</span>
                            </button>
                          )}
                        </div>

                        {connectionsOpen && (
                          <div className="mt-1 space-y-1 pl-1.5">
                            {linkingOpen && linkableNodes.length > 0 && (
                              <form
                                onSubmit={handleAddEdge}
                                className="space-y-1.5 rounded-md border border-line bg-canvas p-2"
                              >
                                <select
                                  aria-label="Relation type"
                                  value={linkRelation}
                                  onChange={(e) =>
                                    setLinkRelation(e.target.value as ConceptRelation)
                                  }
                                  className="h-7 w-full rounded border border-line bg-panel px-2 text-[11.5px] text-ink"
                                >
                                  {(Object.keys(RELATION_LABELS) as ConceptRelation[]).map(
                                    (rel) => (
                                      <option key={rel} value={rel}>
                                        {RELATION_LABELS[rel]}
                                      </option>
                                    ),
                                  )}
                                </select>
                                <select
                                  aria-label="Target concept"
                                  value={linkTargetId}
                                  onChange={(e) => setLinkTargetId(e.target.value)}
                                  className="h-7 w-full rounded border border-line bg-panel px-2 text-[11.5px] text-ink"
                                >
                                  <option value="">Choose concept…</option>
                                  {linkableNodes.map((n) => (
                                    <option key={n.id} value={n.id}>
                                      {n.label}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  type="submit"
                                  size="xs"
                                  variant="accent"
                                  disabled={!linkTargetId}
                                  className="w-full"
                                >
                                  Add link
                                </Button>
                              </form>
                            )}

                            {selectedLinks.incoming.length === 0 &&
                            selectedLinks.outgoing.length === 0 &&
                            !linkingOpen ? (
                              <p className="px-2 py-1 text-[11px] text-dim">
                                No linked concepts yet.
                              </p>
                            ) : (
                              <>
                                {[
                                  ...selectedLinks.incoming.map((link) => ({
                                    ...link,
                                    dir: "in" as const,
                                  })),
                                  ...selectedLinks.outgoing.map((link) => ({
                                    ...link,
                                    dir: "out" as const,
                                  })),
                                ].map(({ node, edge, dir }) => (
                                  <div
                                    key={`${dir}-${node.id}-${edge.relation}`}
                                    className="group flex items-center gap-1 rounded-md pr-1 hover:bg-ink/[0.045]"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => selectConcept(node.id, { focus: true })}
                                      className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1.5 text-left text-[11.5px] text-ink"
                                    >
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <span
                                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                                          style={{
                                            backgroundColor: MASTERY_COLOR_VARS[node.mastery],
                                          }}
                                        />
                                        <span className="truncate">{node.label}</span>
                                      </span>
                                      <span className="shrink-0 text-[10px] text-dim">
                                        {dir === "in"
                                          ? `${edge.relation === "prerequisite" ? "prereq" : edge.relation.replace("_", " ")} →`
                                          : `→ ${edge.relation === "prerequisite" ? "unlocks" : edge.relation.replace("_", " ")}`}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteEdge(edge)}
                                      aria-label={`Remove ${edge.relation} link with ${node.label}`}
                                      title="Remove link"
                                      className="rounded p-1 text-dim opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-danger/10 hover:text-danger"
                                    >
                                      <X className="h-3 w-3" aria-hidden />
                                    </button>
                                  </div>
                                ))}
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {selectedNode.evidence.length > 0 && (
                        <div>
                          <button
                            type="button"
                            aria-expanded={seenInOpen}
                            onClick={() => setSeenInOpen((v) => !v)}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] font-medium text-dim transition-colors hover:bg-ink/[0.045] hover:text-ink"
                          >
                            <span className="flex-1 truncate">Seen in</span>
                            <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-dim/80">
                              <span>{selectedNode.evidence.length}</span>
                              <ChevronRight
                                className={cn(
                                  "h-3 w-3 text-dim/70 transition-transform duration-150 motion-reduce:transition-none",
                                  seenInOpen && "rotate-90",
                                )}
                                aria-hidden
                              />
                            </span>
                          </button>
                          {seenInOpen && (
                            <div className="mt-1 space-y-0.5 pl-1.5">
                              {selectedNode.evidence
                                .slice(-6)
                                .reverse()
                                .map((ev) => {
                                  const sess = sessions.find((s) => s.id === ev.trackId);
                                  return (
                                    <button
                                      key={`${ev.trackId}-${ev.turnId}`}
                                      disabled={!sess || ev.turnId.startsWith("review-")}
                                      type="button"
                                      onClick={() => {
                                        onOpenChange(false);
                                        onJumpToTurn(ev.trackId, ev.turnId);
                                      }}
                                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[11.5px] text-ink transition-colors hover:bg-ink/[0.045] disabled:opacity-50"
                                    >
                                      <span className="min-w-0">
                                        <span className="block truncate">
                                          {evidenceLabel(ev)} {sess?.title}
                                        </span>
                                        {ev.note && (
                                          <span className="mt-0.5 block truncate text-[10.5px] text-dim">
                                            {ev.note}
                                          </span>
                                        )}
                                      </span>
                                      <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-dim">
                                        /{ev.mode}
                                        <ArrowUpRight className="h-3 w-3" aria-hidden />
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 space-y-1.5 border-t border-line bg-panel p-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={() =>
                        startConceptPractice("quiz", `/quiz ${getNextExercisePrompt(selectedNode)}`)
                      }
                      className="w-full text-xs"
                    >
                      Quiz me on this
                    </Button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          startConceptPractice(
                            "feynman",
                            `/feynman Let me explain ${selectedNode.label} in plain words and probe my mental model.`,
                          )
                        }
                        className="w-full text-[11px]"
                      >
                        <MessagesSquare className="h-3 w-3" aria-hidden />
                        Teach-back
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          onOpenChange(false);
                          onStudyConcept(
                            "explain",
                            `/explain Walk me through ${selectedNode.label} from first principles with one concrete example.`,
                          );
                        }}
                        className="w-full text-[11px]"
                      >
                        <BookOpen className="h-3 w-3" aria-hidden />
                        Explain
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col justify-between p-4 text-[12px] text-dim">
                  <div className="space-y-3">
                    <div>
                      <p className="font-medium text-ink">Overview</p>
                      <p className="mt-1 leading-relaxed">
                        Click a concept to trace what blocks it, or click a link to practice that
                        relationship. Drag nodes in 2D to pin your spatial layout.
                      </p>
                    </div>

                    {counts.gap > 0 && (
                      <div className="space-y-1.5 rounded-lg border border-danger/25 bg-danger/8 p-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-danger">
                          <AlertTriangle className="h-3 w-3" aria-hidden />
                          <span>
                            {counts.gap} active gap{counts.gap === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {baseNodes
                            .filter((n) => n.mastery === "gap")
                            .slice(0, 5)
                            .map((gapNode) => (
                              <button
                                key={gapNode.id}
                                type="button"
                                onClick={() => selectConcept(gapNode.id, { focus: true })}
                                className="rounded-md border border-danger/30 bg-panel px-2 py-0.5 text-[11px] text-ink hover:bg-panel-2"
                              >
                                {gapNode.label}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}

                    {triagePlan.frontier.length > 0 && (
                      <div className="space-y-1.5 rounded-lg border border-line bg-canvas/70 p-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                          <Compass className="h-3 w-3 text-ok" aria-hidden />
                          <span>Ready to learn next</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {triagePlan.frontier.slice(0, 5).map((item) => (
                            <button
                              key={item.conceptId}
                              type="button"
                              onClick={() => selectConcept(item.conceptId, { focus: true })}
                              className="rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-ink hover:border-brand"
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-[10.5px] text-dim">
                    <span>
                      <kbd className="rounded border border-line bg-canvas px-1 font-mono">/</kbd>{" "}
                      search
                    </span>
                    <span>
                      <kbd className="rounded border border-line bg-canvas px-1 font-mono">F</kbd>{" "}
                      fit
                    </span>
                    <span>
                      <kbd className="rounded border border-line bg-canvas px-1 font-mono">
                        ← →
                      </kbd>{" "}
                      traverse
                    </span>
                    <span>
                      <kbd className="rounded border border-line bg-canvas px-1 font-mono">
                        Esc
                      </kbd>{" "}
                      clear
                    </span>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StudyEvidence({ node }: { node: ConceptNode }) {
  const latest = node.evidence.at(-1);
  const gap = node.evidence.findLast((entry) => entry.outcome === "gap");
  return (
    <div className="space-y-2 text-xs leading-relaxed [overflow-wrap:anywhere]">
      <p>
        <strong>Latest evidence</strong> {latest ? evidenceLabel(latest) : "No attempt yet"}
      </p>
      {latest?.note && <p>{latest.note}</p>}
      {gap && gap !== latest && (
        <p>
          <strong>Last gap</strong> {gap.note || "Missed recall"}
        </p>
      )}
      <p>
        <strong>Next exercise</strong> {getNextExercisePrompt(node)}
      </p>
    </div>
  );
}
