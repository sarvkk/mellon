"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { BookOpen, Brain, Check, ChevronDown, Code2, Flame, ListTree, MessagesSquare } from "lucide-react";
import type { LearningMode } from "@/lib/acp/protocol";
import { cn } from "@/lib/utils";
import { STUDY_ACTIONS } from "@/lib/study-actions";

const MODE_ICONS: Record<LearningMode, typeof BookOpen> = {
  explain: BookOpen, plan: ListTree, code: Code2,
  feynman: MessagesSquare, quiz: Brain, crucible: Flame,
};

export function StudyModePicker({ learningMode, setLearningMode }: {
  learningMode: LearningMode;
  setLearningMode: (mode: LearningMode) => void;
}) {
  const [modeMenuOpen, setModeMenuOpen] = React.useState(false);
  const activeIntent = STUDY_ACTIONS.find(item => item.mode === learningMode) ?? STUDY_ACTIONS[0];
  const ActiveIntentIcon = MODE_ICONS[activeIntent.mode];
  return (
    <Popover.Root open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
      <Popover.Trigger
        data-tour="mode"
        aria-label={`Study mode: ${activeIntent.verb} (/${activeIntent.mode})`}
        className="group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-dim transition-colors hover:bg-panel-2 hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ActiveIntentIcon className="size-3.5 shrink-0 text-mode @max-[320px]:hidden" aria-hidden />
        <span className="capitalize @max-[280px]:text-[11px]">{activeIntent.verb}</span>
        <ChevronDown
          className="size-3.5 shrink-0 opacity-75 transition-transform duration-150 group-data-[popup-open]:rotate-180 sm:size-4"
          aria-hidden
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={8} className="z-50">
          <Popover.Popup className="max-h-[var(--available-height)] w-[min(92vw,420px)] overflow-y-auto rounded-xl border border-line bg-panel p-2 shadow-lg outline-none">
            {STUDY_ACTIONS.map(({mode, verb, object, hint}) => {
              const Icon = MODE_ICONS[mode];
              const active = mode === learningMode;
              return (
                <button key={mode} data-learning-mode={mode} type="button" aria-pressed={active}
                  onClick={() => { setLearningMode(mode); setModeMenuOpen(false); }}
                  className={cn("flex w-full items-center gap-3 rounded-lg p-2 text-left text-sm transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand",
                    active ? "bg-mode-soft" : "hover:bg-panel-2/70")}>
                  <Icon className="size-4 shrink-0 text-mode" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium first-letter:uppercase">{verb} {object}</span>
                    <span className="block text-xs text-dim">{hint}</span>
                  </span>
                  {active && <Check className="size-3.5 text-mode" aria-hidden />}
                  <code className="text-xs text-dim">/{mode}</code>
                </button>
              );
            })}
            <div className="mt-2 flex items-center justify-between border-t border-line px-2.5 pt-2 text-[11px] text-dim">
              <span>Type <code className="font-mono text-ink">/</code> in the box to switch inline</span>
              <span>
                <kbd className="rounded border border-line bg-panel-2 px-1 py-0.5 text-[10px] text-ink">
                  Alt+M
                </kbd>{" "}
                to cycle
              </span>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
