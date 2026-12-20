"use client";

import * as React from "react";
import { Terminal, BookOpen, RefreshCw, Gauge, Settings, Plus, Clock3 } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ACP_AGENT_IDS, ACP_AGENTS, type AcpAgentId, type LearningMode } from "@/lib/acp/protocol";

export function CommandPalette({
  open,
  onOpenChange,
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

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Commands"
      description="Switch runtime, start a study drill, or open the wire inspector."
      className="max-w-lg border-line bg-panel text-ink"
    >
      <Command className="bg-transparent text-ink">
        <CommandInput placeholder="Search commands…" className="text-ink placeholder:text-dim" />
        <CommandList className="max-h-80">
          <CommandEmpty>No matching command.</CommandEmpty>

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
