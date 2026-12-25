"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Code2,
  Flame,
  GitBranch,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ProjectSummary } from "@/lib/projects";
import {
  broadcastKnowledgeGraphUpdate,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import type {
  DiffHunkSummary,
  FlightCandidateFile,
  PublicFlightSession,
} from "@/lib/flight-sim";

const CONFIDENCE_OPTIONS: ReadonlyArray<{ level: 1 | 2 | 3 | 4; label: string }> = [
  { level: 1, label: "Guess" },
  { level: 2, label: "Shaky" },
  { level: 3, label: "Solid" },
  { level: 4, label: "Bet money" },
];

export function FlightSimDialog({
  open,
  onOpenChange,
  activeProject,
  onGraphSynced,
  onDebriefInChat,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeProject: ProjectSummary | null;
  onGraphSynced: (graph: KnowledgeGraphData) => void;
  onDebriefInChat: (prompt: string) => void;
}) {
  const [mode, setMode] = React.useState<"sabotage" | "reconstruct" | "red-team">("sabotage");
  const [scanning, setScanning] = React.useState(false);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const [isGit, setIsGit] = React.useState(true);
  const [candidates, setCandidates] = React.useState<FlightCandidateFile[]>([]);
  const [recentDiff, setRecentDiff] = React.useState<{
    label: string;
    hunks: DiffHunkSummary[];
  }>({ label: "", hunks: [] });
  const [recentFlights, setRecentFlights] = React.useState<PublicFlightSession[]>([]);
  const [selectedFile, setSelectedFile] = React.useState("");
  const [selectedSymbol, setSelectedSymbol] = React.useState("");
  const [testCommand, setTestCommand] = React.useState("");
  const [fileQuery, setFileQuery] = React.useState("");

  const [launching, setLaunching] = React.useState(false);
  const [session, setSession] = React.useState<PublicFlightSession | null>(null);
  const [editorCode, setEditorCode] = React.useState("");
  const [hypothesis, setHypothesis] = React.useState("");
  const [confidence, setConfidence] = React.useState<1 | 2 | 3 | 4>(3);
  const [checking, setChecking] = React.useState(false);
  const [knockedOutCount, setKnockedOutCount] = React.useState(0);

  const scanProject = React.useCallback(async () => {
    if (!activeProject?.path) return;
    setScanning(true);
    setScanError(null);
    try {
      const res = await fetch("/api/flights/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectPath: activeProject.path }),
      });
      const data = (await res.json()) as {
        isGit?: boolean;
        detectedTestCommand?: string;
        candidates?: FlightCandidateFile[];
        recentDiff?: { label: string; hunks: DiffHunkSummary[] };
        recentFlights?: PublicFlightSession[];
        error?: string;
      };
      if (!res.ok) {
        setScanError(data.error || "Could not scan project.");
        return;
      }
      setIsGit(Boolean(data.isGit));
      setTestCommand((prev) => prev || data.detectedTestCommand || "pnpm test");
      const list = Array.isArray(data.candidates) ? data.candidates : [];
      setCandidates(list);
      if (data.recentDiff) setRecentDiff(data.recentDiff);
      if (Array.isArray(data.recentFlights)) setRecentFlights(data.recentFlights);
      if (list.length > 0) {
        setSelectedFile((prev) =>
          prev && list.some((c) => c.relativePath === prev) ? prev : list[0].relativePath,
        );
      }
    } catch {
      setScanError("Failed to reach Flight Simulator scanner.");
    } finally {
      setScanning(false);
    }
  }, [activeProject?.path]);

  React.useEffect(() => {
    if (open && activeProject?.path && !session) {
      void scanProject();
    }
  }, [open, activeProject?.path, session, scanProject]);

  const activeCandidate = React.useMemo(
    () => candidates.find((c) => c.relativePath === selectedFile) ?? null,
    [candidates, selectedFile],
  );

  const filteredCandidates = React.useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.relativePath.toLowerCase().includes(q) ||
        c.functions.some((f) => f.name.toLowerCase().includes(q)),
    );
  }, [candidates, fileQuery]);

  const handleLaunch = async () => {
    if (!activeProject?.path || !selectedFile || launching || mode === "red-team") return;
    setLaunching(true);
    setScanError(null);
    setKnockedOutCount(0);
    try {
      const res = await fetch("/api/flights/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectPath: activeProject.path,
          projectId: activeProject.id,
          mode,
          targetFile: selectedFile,
          targetSymbol: selectedSymbol || undefined,
          testCommand: testCommand.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { session?: PublicFlightSession; error?: string };
      if (!res.ok || !data.session) {
        setScanError(data.error || "Could not launch flight.");
        return;
      }
      setSession(data.session);
      setEditorCode(data.session.currentContent);
      setHypothesis("");
      setConfidence(3);
      toast.success("Isolated flight worktree ready — real tests are failing.");
    } catch {
      setScanError("Network error while staging isolated worktree.");
    } finally {
      setLaunching(false);
    }
  };

  const handleRunTests = async () => {
    if (!session || checking || session.status !== "active") return;
    setChecking(true);
    try {
      const res = await fetch(`/api/flights/${encodeURIComponent(session.id)}/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          updatedContent: editorCode,
          hypothesis: hypothesis.trim() || undefined,
          confidence,
        }),
      });
      const data = (await res.json()) as {
        session?: PublicFlightSession;
        passed?: boolean;
        knockedOutIds?: string[];
        graph?: KnowledgeGraphData;
        error?: string;
      };
      if (!res.ok || !data.session) {
        toast.error(data.error || "Failed to execute test suite.");
        return;
      }
      setSession(data.session);
      if (data.graph) {
        broadcastKnowledgeGraphUpdate(data.graph);
        onGraphSynced(data.graph);
      }
      if (data.passed) {
        const ko = data.knockedOutIds?.length ?? 0;
        setKnockedOutCount(ko);
        toast.success(
          ko > 0
            ? `Flight survived! Verified mastery recorded · FIRe refreshed ${ko} prerequisite${ko === 1 ? "" : "s"}.`
            : "Flight survived! Compiler-verified mastery recorded in your Knowledge Graph.",
        );
      } else {
        toast.error("Tests still failing — inspect the real output and refine your fix.");
      }
    } catch {
      toast.error("Failed to contact flight test runner.");
    } finally {
      setChecking(false);
    }
  };

  const handleAbort = async () => {
    if (!session || checking) return;
    setChecking(true);
    try {
      const res = await fetch(`/api/flights/${encodeURIComponent(session.id)}/abort`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hypothesis: hypothesis.trim() || undefined,
          confidence,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        session?: PublicFlightSession;
        graph?: KnowledgeGraphData;
      } | null;
      if (!res.ok) {
        toast.error(data?.error || `Failed to abort flight (HTTP ${res.status}).`);
        return;
      }
      if (data?.session) setSession(data.session);
      if (data?.graph) {
        broadcastKnowledgeGraphUpdate(data.graph);
        onGraphSynced(data.graph);
      }
      toast("Forfeited flight — sabotage diff unmasked and worktree cleaned up.");
    } catch {
      toast.error("Failed to contact flight server to abort.");
    } finally {
      setChecking(false);
    }
  };

  const launchRedTeamHunk = (hunk: DiffHunkSummary) => {
    onOpenChange(false);
    onDebriefInChat(
      `/crucible Run an AI-Diff Red-Team flight on this real change in ${hunk.file}. Do NOT summarize it passively. Pick the riskiest invariant or subtle edge case introduced or modified in this diff, ask me to predict what breaks on a concrete adversarial input first, and withhold the answer until I reply.\n\n\`\`\`diff\n${hunk.excerpt}\n\`\`\``,
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(800px,90vh)] max-w-[1100px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[1100px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <DialogTitle className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                <Flame className="h-4 w-4 text-brand" />
                <span>Real-Repo Flight Simulator</span>
                {activeProject && (
                  <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-[10.5px] font-normal text-dim">
                    {activeProject.name}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[11.5px] text-dim">
                Prove mastery against your real compiler and test suite inside an ephemeral git worktree. Your checkout and HEAD are never touched.
              </DialogDescription>
            </div>
            {session && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setSession(null);
                  void scanProject();
                }}
              >
                New flight
              </Button>
            )}
          </div>
        </DialogHeader>

        {!activeProject ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <GitBranch className="h-8 w-8 text-dim/60" />
            <p className="mt-3 text-[14px] font-semibold text-ink">Link a local git repository first</p>
            <p className="mt-1 max-w-md text-[12px] text-dim">
              Add a local project from the sidebar so Mellon can spin up isolated worktrees for Sabotage, Surgical Reconstruction, and AI-Diff Red-Teaming.
            </p>
          </div>
        ) : !session ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[340px_1fr]">
            {/* Left config column */}
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto border-b border-line bg-canvas/55 p-4 md:border-r md:border-b-0">
              <div className="space-y-1.5">
                <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                  Flight mode
                </div>
                <div className="space-y-1.5">
                  {([
                    {
                      id: "sabotage" as const,
                      title: "Sabotage Flight",
                      desc: "Injects one hidden, test-verified bug into a real module. Diagnose and fix without seeing the diff.",
                      icon: AlertTriangle,
                    },
                    {
                      id: "reconstruct" as const,
                      title: "Surgical Reconstruction",
                      desc: "Erases one load-bearing function body while keeping callers & real tests intact. Rebuild from first principles.",
                      icon: Wrench,
                    },
                    {
                      id: "red-team" as const,
                      title: "AI-Diff Red-Team",
                      desc: "Interrogates your latest git diff so you defend its hardest invariants before merging.",
                      icon: GitBranch,
                    },
                  ]).map((item) => {
                    const Icon = item.icon;
                    const active = mode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setMode(item.id)}
                        className={cn(
                          "w-full rounded-lg border p-2.5 text-left transition-colors",
                          active
                            ? "border-brand bg-brand-soft/45"
                            : "border-line bg-panel hover:border-line-strong",
                        )}
                      >
                        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
                          <Icon className="h-3.5 w-3.5 text-brand" />
                          <span>{item.title}</span>
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-dim">{item.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode !== "red-team" && (
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                    Real test command (verified before sabotage)
                  </label>
                  <Input
                    value={testCommand}
                    onChange={(e) => setTestCommand(e.target.value)}
                    placeholder="pnpm test"
                    className="h-8 border-line bg-panel font-mono text-[11.5px] text-ink"
                  />
                  <p className="text-[10.5px] text-dim">
                    Tip: target a fast single test file (e.g. <code className="font-mono text-ink">node --test ...</code>) for 1-second loops.
                  </p>
                </div>
              )}

              <div className="rounded-lg border border-ok/30 bg-ok/5 px-3 py-2 text-[11px] text-dim">
                <div className="flex items-center gap-1.5 font-medium text-ok">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Zero-risk worktree isolation</span>
                </div>
                <p className="mt-0.5 leading-snug">
                  Runs inside <code className="font-mono">tmp/mellon-flights</code> detached at <code className="font-mono">HEAD</code> and cleans up automatically on pass or forfeit.
                </p>
              </div>

              {recentFlights.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                    Recent flights
                  </div>
                  <div className="space-y-1">
                    {recentFlights.slice(0, 4).map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="truncate font-mono text-ink">{f.targetFile}</span>
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase",
                            f.status === "passed"
                              ? "bg-ok/15 text-ok"
                              : f.status === "active"
                                ? "bg-brand-soft text-brand"
                                : "bg-danger/10 text-danger",
                          )}
                        >
                          {f.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right target selector */}
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-5">
              {scanError && (
                <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-[12px] whitespace-pre-wrap text-danger">
                  {scanError}
                </div>
              )}

              {!isGit ? (
                <div className="rounded-lg border border-dashed border-line p-6 text-center text-[12.5px] text-dim">
                  <code className="font-mono text-ink">{activeProject.path}</code> is not a git repository. Initialize git to use isolated worktree flights.
                </div>
              ) : mode === "red-team" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13.5px] font-semibold text-ink">
                        {recentDiff.label || "Recent Diff"}
                      </h3>
                      <p className="text-[11.5px] text-dim">
                        Pick any changed file to interrogate its hardest invariant before you trust or merge it.
                      </p>
                    </div>
                    <Button type="button" size="xs" variant="outline" onClick={() => void scanProject()}>
                      <RefreshCw className={cn("h-3 w-3", scanning && "animate-spin")} />
                      Rescan
                    </Button>
                  </div>
                  {recentDiff.hunks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-line p-6 text-center text-[12px] text-dim">
                      No uncommitted or recent commit diffs found.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {recentDiff.hunks.map((hunk) => (
                        <div
                          key={hunk.file}
                          className="rounded-lg border border-line bg-canvas/70 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[12px] font-semibold text-ink">
                              {hunk.file}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] tabular-nums text-ok">
                                +{hunk.additions}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums text-danger">
                                -{hunk.deletions}
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="accent"
                                onClick={() => launchRedTeamHunk(hunk)}
                              >
                                Red-team diff
                                <ArrowUpRight className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                          <pre className="mt-2 max-h-[140px] overflow-auto rounded border border-line bg-panel p-2 font-mono text-[10.5px] text-dim">
                            <code>{hunk.excerpt.slice(0, 700)}</code>
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13.5px] font-semibold text-ink">
                        Choose a real module to {mode === "sabotage" ? "sabotage" : "reconstruct"}
                      </h3>
                      <p className="text-[11.5px] text-dim">
                        Modules tied to decaying Knowledge Graph concepts surface first.
                      </p>
                    </div>
                    <Input
                      value={fileQuery}
                      onChange={(e) => setFileQuery(e.target.value)}
                      placeholder="Filter files or functions…"
                      className="h-7 w-52 border-line bg-canvas text-[11.5px] text-ink"
                    />
                  </div>

                  {scanning ? (
                    <div className="py-12 text-center text-[12px] text-dim">Scanning tracked source files…</div>
                  ) : (
                    <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                      {filteredCandidates.map((cand) => {
                        const active = cand.relativePath === selectedFile;
                        return (
                          <button
                            key={cand.relativePath}
                            type="button"
                            onClick={() => {
                              setSelectedFile(cand.relativePath);
                              setSelectedSymbol("");
                            }}
                            className={cn(
                              "w-full rounded-lg border px-3 py-2 text-left transition-colors",
                              active
                                ? "border-brand bg-brand-soft/40"
                                : "border-line bg-canvas/65 hover:border-line-strong",
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-[12px] font-medium text-ink">
                                {cand.relativePath}
                              </span>
                              <span className="font-mono text-[10px] tabular-nums text-dim">
                                {cand.functions.length} fn · {cand.lineCount} lines
                              </span>
                            </div>
                            {cand.reason && (
                              <span className="mt-1 inline-block rounded border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-[10px] font-medium text-brand">
                                {cand.reason}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeCandidate && activeCandidate.functions.length > 0 && (
                    <div className="space-y-1.5 border-t border-line pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                          Optional target function ({activeCandidate.functions.length})
                        </span>
                        <select
                          aria-label="Target function"
                          value={selectedSymbol}
                          onChange={(e) => setSelectedSymbol(e.target.value)}
                          className="h-7 rounded border border-line bg-canvas px-2 font-mono text-[11.5px] text-ink"
                        >
                          <option value="">Auto-select covered function</option>
                          {activeCandidate.functions.map((f) => (
                            <option key={f.name} value={f.name}>
                              {f.name}() · L{f.startLine}–L{f.endLine}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      disabled={launching || !selectedFile}
                      onClick={() => void handleLaunch()}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {launching
                        ? "Staging isolated worktree & verifying fault…"
                        : `Launch ${mode === "sabotage" ? "Sabotage" : "Reconstruction"} Flight`}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          /* ------------------------- Active / Debrief Cockpit ------------------------ */
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[400px_1fr]">
            {/* Left instrument panel: Failing symptom + Hypothesis + Calibration */}
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto border-b border-line bg-canvas/65 p-4 lg:border-r lg:border-b-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-brand-soft px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-brand">
                    {session.mode}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-dim">
                    {session.attempts} run{session.attempts === 1 ? "" : "s"}
                  </span>
                </div>
                {session.status === "passed" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-ok/40 bg-ok/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-ok">
                    <CheckCircle2 className="h-3 w-3" />
                    SURVIVED
                  </span>
                ) : session.status === "aborted" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-danger">
                    <XCircle className="h-3 w-3" />
                    FORFEITED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-danger/35 bg-danger/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-danger">
                    <AlertTriangle className="h-3 w-3" />
                    TESTS FAILING
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-line bg-panel p-2.5 text-[11.5px]">
                <div className="font-mono text-[11px] font-semibold text-ink">{session.targetFile}</div>
                <div className="mt-0.5 font-mono text-[10.5px] text-dim">
                  $ {session.testCommand}
                </div>
              </div>

              {session.debrief ? (
                <div
                  className={cn(
                    "space-y-2 rounded-xl border p-3 text-[12px]",
                    session.status === "passed"
                      ? "border-ok/40 bg-ok/10"
                      : "border-brand/35 bg-brand-soft/35",
                  )}
                >
                  <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-ink">
                    Unmasked Flight Debrief ({session.debrief.sabotageKind})
                  </div>
                  <p className="leading-relaxed text-ink">{session.debrief.sabotageSummary}</p>
                  {session.status === "passed" && (
                    <p className="text-[11.5px] font-medium text-ok">
                      Compiler-verified mastery recorded for &ldquo;{session.conceptLabel}&rdquo;
                      {knockedOutCount > 0
                        ? ` · FIRe refreshed ${knockedOutCount} overdue prerequisite${knockedOutCount === 1 ? "" : "s"}.`
                        : "."}
                    </p>
                  )}
                  {session.hypothesis && (
                    <div className="rounded border border-line bg-panel/80 p-2 text-[11px]">
                      <div className="font-medium text-dim">Your recorded hypothesis</div>
                      <p className="mt-0.5 text-ink">{session.hypothesis}</p>
                    </div>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onDebriefInChat(
                        `/crucible I just ${session.status === "passed" ? "survived" : "forfeited"} a ${session.mode} flight on \`${session.targetFile}\` (${session.debrief?.sabotageSummary}). My hypothesis was: "${session.hypothesis || "(none)"}". Probe the deeper invariant and give me one transfer question to make sure it sticks.`,
                      );
                    }}
                  >
                    <Flame className="h-3 w-3 text-brand" />
                    Debrief deeper in /crucible
                  </Button>
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
                  <div className="text-[11px] font-semibold text-ink">
                    1. Record root-cause hypothesis before patching
                  </div>
                  <Textarea
                    value={hypothesis}
                    onChange={(e) => setHypothesis(e.target.value)}
                    rows={3}
                    placeholder="Which invariant broke and why did the test fail?"
                    className="min-h-[64px] resize-none border-line bg-canvas text-[12px] text-ink"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {CONFIDENCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.level}
                        type="button"
                        onClick={() => setConfidence(opt.level)}
                        className={cn(
                          "rounded border px-1.5 py-1 text-[10.5px] transition-colors",
                          confidence === opt.level
                            ? "border-brand bg-brand-soft font-medium text-ink"
                            : "border-line bg-canvas text-dim hover:text-ink",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex min-h-0 flex-1 flex-col gap-1.5">
                <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                  <Terminal className="h-3 w-3" />
                  <span>
                    {session.lastTestOutput ? "Latest real test output" : "Failing symptom"}
                  </span>
                </div>
                <pre className="min-h-[150px] flex-1 overflow-auto rounded-lg border border-line bg-panel p-2.5 font-mono text-[11px] leading-relaxed text-ink">
                  <code>{session.lastTestOutput || session.failingSymptom}</code>
                </pre>
              </div>
            </div>

            {/* Right repair editor */}
            <div className="flex min-h-0 flex-col bg-canvas p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Code2 className="h-3.5 w-3.5 text-brand" />
                  <span className="font-mono text-[12px] font-medium text-ink">
                    {session.targetFile}
                  </span>
                  <span className="font-mono text-[10px] text-dim">(isolated worktree copy)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {session.status === "active" && (
                    <>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setEditorCode(session.currentContent)}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={checking}
                        onClick={() => void handleAbort()}
                      >
                        Forfeit &amp; Unmask
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="accent"
                        disabled={checking}
                        onClick={() => void handleRunTests()}
                      >
                        <Play className="h-3 w-3" />
                        {checking ? "Running real tests…" : "Run Real Tests (⌘↵)"}
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <Textarea
                value={editorCode}
                onChange={(e) => setEditorCode(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && session.status === "active") {
                    e.preventDefault();
                    void handleRunTests();
                  }
                }}
                readOnly={session.status !== "active"}
                spellCheck={false}
                aria-label="Isolated worktree file editor"
                className="min-h-0 flex-1 resize-none border-line bg-panel p-3 font-mono text-[12px] leading-relaxed text-ink"
              />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
