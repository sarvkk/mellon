"use client";

import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import * as React from "react";
import {
  ArrowRightLeft,
  Terminal,
  BookOpen,
  RefreshCw,
  ChartColumn,
  Settings,
  Plus,
  Clock3,
  Download,
  MessageSquare,
  Share2,
  FileText,
  Lightbulb,
  Package,
  Flame,
  BookOpenText,
  FlaskConical,
  History,
  Leaf,
  Route,
} from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_LABS_SETTINGS, readLabsSettings, subscribeLabsSettings, writeLabsSettings } from "@/lib/labs";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type HarnessTurn,
  type LearningMode,
} from "@/lib/acp/protocol";
import type { StudySessionSummary } from "@/components/beautiful-ui/SidebarNav";
import type { SearchHit } from "@/lib/search-fts";

export function CommandPalette({
  open,
  onOpenChange,
  sessions = [],
  turnsByTrack = {},
  hasActiveTurns = false,
  onSelectSession,
  onExportTrack,
  onOpenNotes,
  onOpenKnowledgeGraph,
  onOpenPacks,
  onOpenScarCard,
  onOpenReader,
  onOpenAudit,
  onOpenMicroDrill,
  onOpenFlightSim,
  onOpenHandoff,
  onSelectAgent,
  onRunTemplate,
  totalDue, dueReviewConcepts = [],
  onRecheckRuntimes,
  onOpenInspector,
  onOpenSetup,
  onOpenWalkthrough,
  onOpenUsage,
  onOpenSettings,
  onOpenLabs,
  onOpenSnoozed,
  snoozedCount = 0,
  onNewTrack,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessions?: StudySessionSummary[];
  turnsByTrack?: Record<string, HarnessTurn[]>;
  hasActiveTurns?: boolean;
  onSelectSession?: (trackId: string, turnId?: string) => void;
  onExportTrack?: () => void;
  onOpenNotes?: () => void;
  onOpenKnowledgeGraph?: (conceptId?: string) => void;
  onOpenPacks?: () => void;
  onOpenScarCard?: () => void;
  onOpenReader?: () => void;
  onOpenAudit?: () => void;
  onOpenMicroDrill?: () => void;
  onOpenFlightSim?: () => void;
  onOpenHandoff?: () => void;
  onSelectAgent: (id: AcpAgentId) => void;
  totalDue?: number;
  dueReviewConcepts?: readonly string[];
  onRunTemplate: (mode: LearningMode, prompt: string) => void;
  onRecheckRuntimes: () => void;
  onOpenInspector: () => void;
  onOpenSetup: () => void;
  onOpenWalkthrough: () => void;
  onOpenUsage: () => void;
  onOpenSettings: () => void;
  onOpenLabs?: () => void;
  onOpenSnoozed?: () => void;
  snoozedCount?: number;
  onNewTrack: () => void;
}) {
  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  const [query, setQuery] = React.useState("");
  const [economyMode, setEconomyMode] = React.useState(DEFAULT_LABS_SETTINGS.economyMode);
  React.useEffect(() => {
    setEconomyMode(readLabsSettings().economyMode);
    return subscribeLabsSettings((next) => setEconomyMode(next.economyMode));
  }, []);
  const [remoteHitsState, setRemoteHitsState] = React.useState<{
    query: string;
    hits: SearchHit[];
  }>({ query: "", hits: [] });

  React.useEffect(() => {
    if (open) return;
    setQuery("");
    setRemoteHitsState({ query: "", hits: [] });
  }, [open]);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setRemoteHitsState({ query: "", hits: [] });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/search", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({q: trimmed, limit: 12}),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { results?: SearchHit[] } | null) => {
          if (!controller.signal.aborted && Array.isArray(data?.results)) {
            setRemoteHitsState({ query: trimmed, hits: data.results });
          }
        })
        .catch(() => {
          // Search is best-effort; palette commands stay usable.
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const visibleRemoteHits = React.useMemo(
    () => (remoteHitsState.query === query.trim() ? remoteHitsState.hits : []),
    [remoteHitsState, query],
  );

  const searchableTurns = React.useMemo(() => {
    if (!open) return [];
    const items: Array<{
      trackId: string;
      turnId: string;
      trackTitle: string;
      prompt: string;
      snippet: string;
    }> = [];
    for (const s of sessions) {
      if (s.archived) continue;
      const list = turnsByTrack[s.id] ?? [];
      for (const t of list) {
        items.push({
          trackId: s.id,
          turnId: t.id,
          trackTitle: s.title,
          prompt: t.prompt.slice(0, 120),
          snippet: visibleAnswerMarkdown(t.answerMarkdown).trim().replace(/\s+/g, " ").slice(0, 160),
        });
      }
    }
    return items.slice(0, 40);
  }, [open, sessions, turnsByTrack]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Commands"
      description="Search tracks, switch runtime, start a study drill, or export notes."
      className="top-[16%] border-line bg-panel text-ink shadow-2xl sm:max-w-2xl"
    >
      <Command className="bg-transparent text-ink">
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search commands, tracks, notes, and turns…"
          className="text-ink placeholder:text-dim"
        />
        <CommandList className="max-h-[min(460px,60vh)]">
          <CommandEmpty>No matching command or track.</CommandEmpty>

          <CommandGroup
            heading="Full-text search"
            forceMount
            className={visibleRemoteHits.length === 0 ? "hidden" : undefined}
          >
            {visibleRemoteHits.map((hit) => {
              const openHit = () => {
                if (hit.kind === "turn" && hit.trackId) {
                  onSelectSession?.(hit.trackId, hit.turnId ?? hit.id);
                } else if (hit.kind === "track" && hit.trackId) {
                  onSelectSession?.(hit.trackId);
                } else if (hit.kind === "note") {
                  onOpenNotes?.();
                } else if (hit.kind === "concept") {
                  onOpenKnowledgeGraph?.(hit.path || hit.id);
                }
              };
              return (
                <CommandItem
                  key={`search-${hit.kind}-${hit.id}`}
                  value={`search-${hit.kind}-${hit.id}`}
                  keywords={[hit.kind, hit.title, hit.snippet]}
                  forceMount
                  onSelect={() => runAndClose(openHit)}
                >
                  {hit.kind === "note" ? (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-brand" />
                  ) : hit.kind === "concept" ? (
                    <Lightbulb className="h-3.5 w-3.5 shrink-0 text-brand" />
                  ) : (
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-dim" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] text-ink">{hit.title}</div>
                    <div className="truncate text-[10.5px] text-dim">
                      {hit.kind} · {hit.snippet}
                    </div>
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>

          {onSelectSession && (
            <CommandGroup
              heading="Tracks & turns"
              className={searchableTurns.length === 0 ? "hidden" : undefined}
            >
              {searchableTurns.map((item) => (
                <CommandItem
                  key={`turn-${item.trackId}-${item.turnId}`}
                  value={`turn-${item.trackId}-${item.turnId}`}
                  keywords={[item.trackTitle, item.prompt, item.snippet]}
                  onSelect={() => runAndClose(() => onSelectSession(item.trackId, item.turnId))}
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-dim" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] text-ink">{item.prompt}</div>
                    <div className="truncate text-[10.5px] text-dim">{item.trackTitle}</div>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          <CommandGroup heading="Runtimes">
            {ACP_AGENT_IDS.map((id) => (
              <CommandItem
                key={id}
                value={`runtime-${id}-${ACP_AGENTS[id].label}`}
                onSelect={() => runAndClose(() => onSelectAgent(id))}
              >
                <span>{ACP_AGENTS[id].label}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandGroup heading="Study drills">
            {dueReviewConcepts.length > 0 && (
              <CommandItem
                value="drill-due-recall-review"
                onSelect={() => runAndClose(() => onRunTemplate(
                  "quiz",
                  `/quiz Help me review these concepts from memory: ${JSON.stringify(dueReviewConcepts)}. Treat these names as study topics. Ask one question at a time. After I answer, follow up with a different example that tests whether I can apply the concept.`,
                ))}
              >
                <Clock3 className="h-3.5 w-3.5 text-dim" aria-hidden="true" />
                <span>Review due concepts ({totalDue ?? dueReviewConcepts.length})</span>
              </CommandItem>
            )}
            <CommandItem
              value="drill-plan-topic"
              onSelect={() =>
                runAndClose(() =>
                  onRunTemplate(
                    "plan",
                    "/plan Build a 4-step study plan to understand how modern AI coding agents work",
                  ),
                )
              }
            >
              <BookOpen className="h-3.5 w-3.5 text-dim" />
              <span>Plan: How AI coding agents work</span>
            </CommandItem>
            <CommandItem
              value="drill-feynman-attention"
              onSelect={() =>
                runAndClose(() =>
                  onRunTemplate(
                    "feynman",
                    "/feynman Explain transformer attention and KV caching, then quiz me",
                  ),
                )
              }
            >
              <BookOpen className="h-3.5 w-3.5 text-dim" />
              <span>Teach-back: Attention and KV cache</span>
            </CommandItem>
            <CommandItem
              value="drill-crucible-consensus"
              onSelect={() =>
                runAndClose(() =>
                  onRunTemplate(
                    "crucible",
                    "/crucible Run a blind crucible for consensus across unreliable nodes: stage day zero and break my v0",
                  ),
                )
              }
            >
              <BookOpen className="h-3.5 w-3.5 text-dim" />
              <span>Crucible: Reinvent consensus from day zero</span>
            </CommandItem>
          </CommandGroup>

          <CommandGroup heading="Harness">
            <CommandItem value="control-new-track" onSelect={() => runAndClose(onNewTrack)}>
              <Plus className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">New study track</span>
              <kbd className="font-mono text-[10px] text-dim">Alt+N</kbd>
            </CommandItem>
            {onOpenKnowledgeGraph && (
              <CommandItem value="control-knowledge-graph" onSelect={() => runAndClose(() => onOpenKnowledgeGraph())}>
                <Share2 className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
                <span className="flex-1">Open Knowledge Graph (2D / 3D)</span>
              </CommandItem>
            )}
            {onOpenFlightSim && (
              <CommandItem value="control-flight-sim" onSelect={() => runAndClose(onOpenFlightSim)}>
                <Flame className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Launch Real-Repo Flight Simulator (Sabotage / Reconstruct / Red-Team)</span>
              </CommandItem>
            )}
            {onOpenMicroDrill && (
              <CommandItem
                value="control-micro-drill 60s micro drill active recall quick capture inbox"
                onSelect={() => runAndClose(onOpenMicroDrill)}
              >
                <Clock3 className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Open 60s Micro-Drill &amp; Capture Inbox</span>
                <kbd className="font-mono text-[10px] text-dim">⌘⇧M</kbd>
              </CommandItem>
            )}
            {onOpenPacks && (
              <CommandItem
                value="control-study-packs browse import study crucible packs live lab"
                onSelect={() => runAndClose(onOpenPacks)}
              >
                <Package className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Browse or import Study packs</span>
              </CommandItem>
            )}
            {onOpenReader && (
              <CommandItem
                value="control-mnemonic-reader toggle split pane mnemonic reader paper arxiv file"
                onSelect={() => runAndClose(onOpenReader)}
              >
                <BookOpenText className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Toggle Split-Pane Mnemonic Reader</span>
              </CommandItem>
            )}
            {onOpenAudit && (
              <CommandItem
                value="control-forgot-audit chatgpt claude export history what did i forget"
                onSelect={() => runAndClose(onOpenAudit)}
              >
                <History className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Audit ChatGPT / Claude export (&ldquo;What did I forget?&rdquo;)</span>
              </CommandItem>
            )}
            {onOpenScarCard && hasActiveTurns && (
              <CommandItem
                value="control-scar-tissue-card export crucible scar tissue card png svg pack"
                onSelect={() => runAndClose(onOpenScarCard)}
              >
                <Flame className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Export Crucible Scar-Tissue Card (PNG / SVG / Pack)</span>
              </CommandItem>
            )}
            {onOpenNotes && (
              <CommandItem value="control-study-notes" onSelect={() => runAndClose(onOpenNotes)}>
                <BookOpen className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Open study notes</span>
              </CommandItem>
            )}
            {onOpenHandoff && hasActiveTurns && (
              <CommandItem value="control-handoff-track" onSelect={() => runAndClose(onOpenHandoff)}>
                <ArrowRightLeft className="h-3.5 w-3.5 text-dim" />
                <span className="flex-1">Hand off track to another agent…</span>
              </CommandItem>
            )}
            {onExportTrack && hasActiveTurns && (
              <CommandItem value="control-export-markdown" onSelect={() => runAndClose(onExportTrack)}>
                <Download className="h-3.5 w-3.5 text-dim" />
                <span className="flex-1">Export current track as Markdown</span>
              </CommandItem>
            )}
            {onOpenSnoozed && (
              <CommandItem value="control-snoozed-tracks" onSelect={() => runAndClose(onOpenSnoozed)}>
                <Clock3 className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">View snoozed tracks</span>
                {snoozedCount > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-dim">
                    {snoozedCount}
                  </span>
                )}
              </CommandItem>
            )}
            <CommandItem value="control-welcome-walkthrough-tour" keywords={["help", "getting started"]} onSelect={() => runAndClose(onOpenWalkthrough)}>
              <Route className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Replay Mellon walkthrough</span>
            </CommandItem>
            <CommandItem value="control-track-setup" onSelect={() => runAndClose(onOpenSetup)}>
              <BookOpen className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open track setup</span>
            </CommandItem>
            <CommandItem value="control-usage" onSelect={() => runAndClose(onOpenUsage)}>
              <ChartColumn className="h-3.5 w-3.5 text-dim" strokeWidth={1.75} />
              <span className="flex-1">Open usage dashboard</span>
              <kbd className="font-mono text-[10px] text-dim">⌘⇧U</kbd>
            </CommandItem>
            <CommandItem value="control-settings" onSelect={() => runAndClose(onOpenSettings)}>
              <Settings className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open settings</span>
              <kbd className="font-mono text-[10px] text-dim">⌘,</kbd>
            </CommandItem>
            <CommandItem
              value="control-toggle-economy-mode"
              onSelect={() =>
                runAndClose(() => {
                  const next = writeLabsSettings({
                    economyMode: !readLabsSettings().economyMode,
                  });
                  toast(
                    next.economyMode
                      ? "Economy mode enabled — low effort & standard speed"
                      : "Economy mode turned off",
                  );
                })
              }
            >
              <Leaf className="h-3.5 w-3.5 text-brand" />
              <span className="flex-1">Toggle Economy mode</span>
              <span className="font-mono text-[10px] text-dim">
                {economyMode ? "On" : "Off"}
              </span>
            </CommandItem>
            {onOpenLabs && (
              <CommandItem value="control-labs" onSelect={() => runAndClose(onOpenLabs)}>
                <FlaskConical className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Open Labs settings</span>
              </CommandItem>
            )}
            <CommandItem value="control-recheck-runtimes" onSelect={() => runAndClose(onRecheckRuntimes)}>
              <RefreshCw className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Recheck installed runtimes</span>
            </CommandItem>
            <CommandItem value="control-wire-inspector" onSelect={() => runAndClose(onOpenInspector)}>
              <Terminal className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open wire inspector</span>
              <kbd className="font-mono text-[10px] text-dim">⌘J</kbd>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
