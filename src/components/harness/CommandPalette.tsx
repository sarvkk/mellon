"use client";

import * as React from "react";
import {
  Terminal,
  BookOpen,
  RefreshCw,
  Gauge,
  Settings,
  Plus,
  Clock3,
  Download,
  MessageSquare,
  Network,
} from "lucide-react";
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
  onSelectAgent,
  onRunTemplate,
  onRecheckRuntimes,
  onOpenInspector,
  onOpenSetup,
  onOpenUsage,
  onOpenSettings,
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
  onOpenKnowledgeGraph?: () => void;
  onSelectAgent: (id: AcpAgentId) => void;
  onRunTemplate: (mode: LearningMode, prompt: string) => void;
  onRecheckRuntimes: () => void;
  onOpenInspector: () => void;
  onOpenSetup: () => void;
  onOpenUsage: () => void;
  onOpenSettings: () => void;
  onOpenSnoozed?: () => void;
  snoozedCount?: number;
  onNewTrack: () => void;
}) {
  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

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
          snippet: t.answerMarkdown.replace(/\s+/g, " ").slice(0, 160),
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
      className="max-w-lg border-line bg-panel text-ink"
    >
      <Command className="bg-transparent text-ink">
        <CommandInput placeholder="Search commands, tracks, and turns…" className="text-ink placeholder:text-dim" />
        <CommandList className="max-h-80">
          <CommandEmpty>No matching command or track.</CommandEmpty>

          {onSelectSession && searchableTurns.length > 0 && (
            <CommandGroup heading="Tracks & turns">
              {searchableTurns.map((item) => (
                <CommandItem
                  key={`turn-${item.trackId}-${item.turnId}`}
                  value={`turn ${item.trackTitle} ${item.prompt} ${item.snippet} ${item.turnId}`}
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
          </CommandGroup>

          <CommandGroup heading="Harness">
            <CommandItem value="control-new-track" onSelect={() => runAndClose(onNewTrack)}>
              <Plus className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">New study track</span>
              <kbd className="font-mono text-[10px] text-dim">Alt+N</kbd>
            </CommandItem>
            {onOpenKnowledgeGraph && (
              <CommandItem value="control-knowledge-graph" onSelect={() => runAndClose(onOpenKnowledgeGraph)}>
                <Network className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Open Knowledge Graph (2D / 3D)</span>
              </CommandItem>
            )}
            {onOpenNotes && (
              <CommandItem value="control-study-notes" onSelect={() => runAndClose(onOpenNotes)}>
                <BookOpen className="h-3.5 w-3.5 text-brand" />
                <span className="flex-1">Open study notes</span>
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
            <CommandItem value="control-track-setup" onSelect={() => runAndClose(onOpenSetup)}>
              <BookOpen className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open track setup</span>
            </CommandItem>
            <CommandItem value="control-usage" onSelect={() => runAndClose(onOpenUsage)}>
              <Gauge className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open usage dashboard</span>
              <kbd className="font-mono text-[10px] text-dim">⌘⇧U</kbd>
            </CommandItem>
            <CommandItem value="control-settings" onSelect={() => runAndClose(onOpenSettings)}>
              <Settings className="h-3.5 w-3.5 text-dim" />
              <span className="flex-1">Open settings</span>
              <kbd className="font-mono text-[10px] text-dim">⌘,</kbd>
            </CommandItem>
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
