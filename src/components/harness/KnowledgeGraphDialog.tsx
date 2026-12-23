"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Box,
  Layers,
  Network,
  Plus,
  Search,
  Sparkles,
  Trash2,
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
import { cn } from "@/lib/utils";
import dynamic from "next/dynamic";
import {
  MASTERY_COLORS,
  slugifyConceptId,
  type ConceptNode,
  type KnowledgeGraphData,
  type MasteryLevel,
} from "@/lib/knowledge-graph";

const KnowledgeGraphCanvas = dynamic(
  () => import("@/components/harness/KnowledgeGraphCanvas").then((mod) => mod.KnowledgeGraphCanvas),
  { ssr: false },
);
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import type { LearningMode } from "@/lib/acp/protocol";

const MASTERY_LABELS: Record<MasteryLevel, string> = {
  mastered: "Mastered",
  practiced: "Practiced",
  introduced: "Introduced",
  gap: "Gap",
};

const MASTERY_ORDER: MasteryLevel[] = ["mastered", "practiced", "introduced", "gap"];

export function KnowledgeGraphDialog({
  open,
  onOpenChange,
  graph,
  initialScope = "all",
  activeTrackId,
  sessions,
  onUpdateGraph,
  onJumpToTurn,
  onStudyConcept,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  graph: KnowledgeGraphData;
  initialScope?: "track" | "all";
  activeTrackId: string;
  sessions: StudySessionSummary[];
  onUpdateGraph: (next: KnowledgeGraphData) => void;
  onJumpToTurn: (trackId: string, turnId?: string) => void;
  onStudyConcept: (mode: LearningMode, prompt: string) => void;
}) {
  const [scope, setScope] = React.useState<"track" | "all">(initialScope);
  const [viewMode, setViewMode] = React.useState<"2d" | "3d">("2d");
  const [graphView, setGraphView] = React.useState<"all" | "neighborhood">("all");
  const [masteryFilter, setMasteryFilter] = React.useState<"all" | MasteryLevel>("all");
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [addingOpen, setAddingOpen] = React.useState(false);
  const [newLabel, setNewLabel] = React.useState("");
  const [newSummary, setNewSummary] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setScope(initialScope === "track" && activeTrackId ? "track" : "all");
    }
  }, [open, initialScope, activeTrackId]);

  const scopedNodes = React.useMemo(() => {
    let list = graph.nodes;
    if (scope === "track" && activeTrackId) {
      list = list.filter((n) => n.trackIds.includes(activeTrackId));
    }
    if (masteryFilter !== "all") {
      list = list.filter((n) => n.mastery === masteryFilter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (n) => n.label.toLowerCase().includes(q) || n.summary.toLowerCase().includes(q),
      );
    }
    return list;
  }, [graph.nodes, scope, activeTrackId, masteryFilter, query]);

  const scopedEdges = React.useMemo(() => {
    if (scope === "track" && activeTrackId) {
      return graph.edges.filter((e) => e.trackIds.includes(activeTrackId));
    }
    return graph.edges;
  }, [graph.edges, scope, activeTrackId]);

  const selectedNode: ConceptNode | null = React.useMemo(() => {
    if (selectedId) {
      const found = scopedNodes.find((n) => n.id === selectedId);
      if (found) return found;
    }
    return scopedNodes[0] ?? null;
  }, [scopedNodes, selectedId]);

  const neighborhoodIds = React.useMemo(() => {
    if (!selectedNode) return null;
    const ids = new Set<string>([selectedNode.id]);
    for (const edge of scopedEdges) {
      if (edge.source === selectedNode.id) ids.add(edge.target);
      if (edge.target === selectedNode.id) ids.add(edge.source);
    }
    return ids;
  }, [selectedNode, scopedEdges]);

  const visibleNodes = React.useMemo(() => {
    if (graphView !== "neighborhood" || !neighborhoodIds) return scopedNodes;
    return scopedNodes.filter((node) => neighborhoodIds.has(node.id));
  }, [graphView, neighborhoodIds, scopedNodes]);

  const visibleEdges = React.useMemo(() => {
    if (graphView !== "neighborhood" || !neighborhoodIds) return scopedEdges;
    return scopedEdges.filter(
      (edge) => neighborhoodIds.has(edge.source) && neighborhoodIds.has(edge.target),
    );
  }, [graphView, neighborhoodIds, scopedEdges]);

  const connectionCounts = React.useMemo(() => {
    if (!selectedNode) return { prereqs: 0, dependents: 0 };
    let prereqs = 0;
    let dependents = 0;
    for (const edge of scopedEdges) {
      if (edge.target === selectedNode.id) prereqs += 1;
      if (edge.source === selectedNode.id) dependents += 1;
    }
    return { prereqs, dependents };
  }, [selectedNode, scopedEdges]);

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

  const deleteNode = (id: string) => {
    onUpdateGraph({
      ...graph,
      updatedAt: new Date().toISOString(),
      nodes: graph.nodes.filter((n) => n.id !== id),
      edges: graph.edges.filter((e) => e.source !== id && e.target !== id),
    });
    if (selectedId === id) setSelectedId(null);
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
          n.id === id ? { ...n, summary: newSummary.trim() || n.summary, updatedAt: now } : n,
        )
      : [
          ...graph.nodes,
          {
            id,
            label,
            summary: newSummary.trim(),
            mastery: "introduced" as MasteryLevel,
            manualOverride: true,
            trackIds: activeTrackId ? [activeTrackId] : [],
            projectIds: [],
            evidence: [],
            updatedAt: now,
          },
        ];
    onUpdateGraph({ ...graph, updatedAt: now, nodes: nextNodes });
    setSelectedId(id);
    setNewLabel("");
    setNewSummary("");
    setAddingOpen(false);
  };

  const counts = React.useMemo(() => {
    const base =
      scope === "track" && activeTrackId
        ? graph.nodes.filter((n) => n.trackIds.includes(activeTrackId))
        : graph.nodes;
    return {
      total: base.length,
      mastered: base.filter((n) => n.mastery === "mastered").length,
      practiced: base.filter((n) => n.mastery === "practiced").length,
      introduced: base.filter((n) => n.mastery === "introduced").length,
      gap: base.filter((n) => n.mastery === "gap").length,
    };
  }, [graph.nodes, scope, activeTrackId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(740px,88vh)] max-w-[1060px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[1060px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Network className="h-4 w-4 text-brand" />
                <span>Knowledge Graph</span>
                <span className="font-mono text-[11px] font-normal tabular-nums text-dim">
                  {counts.total} concept{counts.total === 1 ? "" : "s"}
                </span>
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[11.5px] text-dim">
                Concepts grow automatically from your study turns and promote as you practice or pass quizzes.
              </DialogDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeTrackId && (
                <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setScope("track")}
                    className={cn(
                      "rounded px-2.5 py-1 transition-colors",
                      scope === "track"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    This track
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope("all")}
                    className={cn(
                      "rounded px-2.5 py-1 transition-colors",
                      scope === "all"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    All knowledge
                  </button>
                </div>
              )}

              <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setViewMode("2d")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2.5 py-1 transition-colors",
                    viewMode === "2d"
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  <Layers className="h-3 w-3" />
                  2D
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("3d")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2.5 py-1 transition-colors",
                    viewMode === "3d"
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  <Box className="h-3 w-3" />
                  3D
                </button>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(["all", ...MASTERY_ORDER] as const).map((level) => {
                const active = masteryFilter === level;
                const count = level === "all" ? counts.total : counts[level];
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setMasteryFilter(level)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                      active
                        ? "border-brand bg-brand-soft font-medium text-ink"
                        : "border-line bg-canvas text-dim hover:text-ink",
                    )}
                  >
                    {level !== "all" && (
                      <span
                        aria-hidden
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: MASTERY_COLORS[level] }}
                      />
                    )}
                    <span>{level === "all" ? "All" : MASTERY_LABELS[level]}</span>
                    <span className="font-mono text-[10px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setGraphView("all")}
                  className={cn(
                    "rounded px-2 py-0.5 transition-colors motion-reduce:transition-none",
                    graphView === "all" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink",
                  )}
                  title="Show every concept in scope"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setGraphView("neighborhood")}
                  disabled={!selectedNode}
                  className={cn(
                    "rounded px-2 py-0.5 transition-colors motion-reduce:transition-none disabled:opacity-40",
                    graphView === "neighborhood"
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:text-ink",
                  )}
                  title="Focus selected concept and its 1-hop prerequisites/dependents"
                >
                  Neighborhood
                </button>
              </div>
              <div className="relative w-44">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-dim" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter concepts…"
                  className="h-7 border-line bg-canvas pl-7 text-[11.5px] text-ink"
                />
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setAddingOpen((o) => !o)}
              >
                <Plus className="h-3 w-3" />
                Add concept
              </Button>
            </div>
          </div>

          {addingOpen && (
            <form
              onSubmit={handleAddConcept}
              className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas p-2"
            >
              <Input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Concept name (e.g. KV Cache)"
                className="h-7 flex-1 border-line bg-panel text-xs text-ink"
              />
              <Input
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                placeholder="One-line summary (optional)"
                className="h-7 flex-[1.5] border-line bg-panel text-xs text-ink"
              />
              <Button type="submit" size="xs" variant="accent">
                Save
              </Button>
            </form>
          )}
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1fr_290px]">
          <div className="relative min-h-[280px] border-b border-line md:border-r md:border-b-0">
            {scopedNodes.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <Network className="h-7 w-7 text-dim/60" />
                <p className="mt-2.5 text-[13.5px] font-medium text-ink">
                  {graph.nodes.length === 0
                    ? "Your knowledge graph is empty"
                    : "No concepts match this view"}
                </p>
                <p className="mt-1 max-w-sm text-[12px] text-dim">
                  Concepts appear automatically after tutoring turns, teach-backs, and quizzes — or
                  add one manually above.
                </p>
              </div>
            ) : (
              <KnowledgeGraphCanvas
                nodes={visibleNodes}
                edges={visibleEdges}
                mode={viewMode}
                selectedId={selectedNode?.id ?? null}
                onSelectNode={setSelectedId}
              />
            )}
          </div>

          {/* Inspector panel */}
          <aside className="flex min-h-0 flex-col overflow-y-auto bg-panel-2/30 p-4">
            {selectedNode ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-semibold text-ink">{selectedNode.label}</h3>
                    <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-dim">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: MASTERY_COLORS[selectedNode.mastery] }}
                      />
                      <span>{MASTERY_LABELS[selectedNode.mastery]}</span>
                    </div>
                    <div className="mt-1 text-[10.5px] text-dim">
                      {connectionCounts.prereqs} incoming · {connectionCounts.dependents} outgoing link
                      {connectionCounts.prereqs + connectionCounts.dependents === 1 ? "" : "s"}
                      {graphView === "neighborhood" ? " · 1-hop view" : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteNode(selectedNode.id)}
                    title="Delete concept"
                    className="rounded p-1 text-dim transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedNode.summary && (
                  <p className="rounded-md border border-line bg-canvas/70 px-3 py-2 text-[12px] leading-relaxed text-ink">
                    {selectedNode.summary}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-dim">
                    Mastery status
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {MASTERY_ORDER.map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setNodeMastery(selectedNode.id, lvl)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11.5px] transition-colors",
                          selectedNode.mastery === lvl
                            ? "border-brand bg-brand-soft font-medium text-ink"
                            : "border-line bg-canvas text-dim hover:text-ink",
                        )}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: MASTERY_COLORS[lvl] }}
                        />
                        {MASTERY_LABELS[lvl]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-dim">
                    Practice this concept
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={() => {
                        onOpenChange(false);
                        onStudyConcept(
                          "quiz",
                          `/quiz Test my understanding of ${selectedNode.label} with a prediction and transfer question.`,
                        );
                      }}
                      className="w-full justify-start text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Quiz me on this
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOpenChange(false);
                        onStudyConcept(
                          "feynman",
                          `/feynman Let me explain ${selectedNode.label} in plain words and probe my mental model.`,
                        );
                      }}
                      className="w-full justify-start text-xs"
                    >
                      Feynman teach-back
                    </Button>
                  </div>
                </div>

                {selectedNode.evidence.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-dim">
                      Seen in ({selectedNode.evidence.length})
                    </div>
                    <div className="space-y-1">
                      {selectedNode.evidence.slice(-5).reverse().map((ev) => {
                        const sess = sessions.find((s) => s.id === ev.trackId);
                        return (
                          <button
                            key={`${ev.trackId}-${ev.turnId}`}
                            type="button"
                            onClick={() => {
                              onOpenChange(false);
                              onJumpToTurn(ev.trackId, ev.turnId);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-md border border-line bg-canvas/70 px-2.5 py-1.5 text-left text-[11.5px] text-ink transition-colors hover:border-line-strong hover:bg-panel-2"
                          >
                            <span className="min-w-0">
                              <span className="block truncate">{sess?.title || ev.trackId}</span>
                              {ev.outcome && ev.note && (
                                <span className="mt-0.5 block text-[10.5px] text-dim">{ev.note}</span>
                              )}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-dim">
                              /{ev.mode}
                              <ArrowUpRight className="h-3 w-3" />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-dim">Select a node to inspect mastery and jump to its turns.</p>
            )}
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
