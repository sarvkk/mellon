"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { ArrowUpLeft, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LearningMode } from "@/lib/acp/protocol";

const examples: Record<LearningMode, string> = {
  explain: "Why does binary search need a sorted list?",
  plan: "Help me learn search algorithms, starting with binary search.",
  code: "Help me write binary search and test its boundary cases.",
  feynman: "Let me explain binary search in my own words. Check my reasoning.",
  quiz: "Quiz me on binary search, one question at a time.",
  crucible: "Help me invent a fast way to find a number in a sorted list.",
};

const tips = [
  ["prompt", "Start with a question", "Type a topic or use the paperclip to link a project. You can edit your question until you press Enter to send it."],
  ["mode", "Choose how to study", "Use this menu or type / in an empty prompt. Try /explain for a new idea, /quiz to test yourself, or /feynman to explain it back."],
  ["model", "Choose your agent and model", "This picker controls who receives your question and attachments. Set up an agent, or use Providers to connect a local model or API key."],
  ["track", "Keep topics separate", "Your first message starts a track, saved on this device. Find it in the sidebar or choose New track to start another topic."],
  ["tools", "Practice what you learned", "Open Tools for study packs and short recall drills. To replay this walkthrough, go to Settings → Learning → Replay tour."],
] as const;

export function WorkspaceTour({ paused, mode, sidebarCollapsed, onUseExample, onOpenSettings, onClose }: {
  paused: boolean;
  mode: LearningMode;
  sidebarCollapsed: boolean;
  onUseExample?: (prompt: string) => void;
  onOpenSettings: (section: "agents" | "providers") => void;
  onClose: () => void;
}) {
  const [step, setStep] = React.useState(0);
  const [target, title, body] = tips[step];
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const nextButton = React.useRef<HTMLButtonElement>(null);
  const selector = target === "track" && sidebarCollapsed ? "sidebar" : target;

  // Sending the first prompt replaces the empty composer with a docked one.
  React.useLayoutEffect(() => {
    const element = paused ? null : document.querySelector<HTMLElement>(`[data-tour="${selector}"]`);
    if (element !== anchor) setAnchor(element);
  });
  React.useLayoutEffect(() => {
    if (!anchor) return;
    anchor.setAttribute("data-tour-active", "");
    return () => anchor.removeAttribute("data-tour-active");
  }, [anchor]);

  if (paused || !anchor) return null;
  return (
    <Popover.Root open modal={false} onOpenChange={(open, details) => {
      if (open) return;
      if (details.reason === "escape-key") onClose();
      else details.cancel();
    }}>
      <Popover.Portal>
        <Popover.Positioner anchor={anchor} side={selector === "track" ? "right" : "bottom"} sideOffset={12} collisionPadding={12} className="z-40">
          <Popover.Popup initialFocus={nextButton} finalFocus={false}
            className="max-h-[calc(100dvh-24px)] w-[min(340px,90vw)] overflow-y-auto rounded-xl border border-line bg-panel p-4 text-ink shadow-lg outline-none">
            <div aria-live="polite" aria-atomic="true">
              <div className="flex items-center justify-between gap-2">
                <Popover.Title className="text-sm font-semibold">{title}</Popover.Title>
                <Button size="icon-sm" variant="ghost" aria-label="Close tour" onClick={onClose}><X /></Button>
              </div>
              <Popover.Description className="mt-1 text-[13px] leading-relaxed text-dim">{body}</Popover.Description>
            </div>
            {target === "prompt" && onUseExample && (
              <button type="button" onClick={() => onUseExample(examples[mode])}
                className="mt-3 flex w-full items-start gap-2 rounded-lg bg-brand-soft p-2.5 text-left text-xs text-ink hover:bg-panel-2">
                <ArrowUpLeft className="size-4 shrink-0 text-brand" />
                <span><span className="mb-1 block font-medium text-brand">Use example</span>{examples[mode]}</span>
              </button>
            )}
            {target === "model" && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => onOpenSettings("agents")}>Agents</Button>
                <Button size="sm" variant="outline" onClick={() => onOpenSettings("providers")}>Providers</Button>
              </div>
            )}
            <div className="mt-4 flex items-center gap-2">
              <span className="mr-auto text-xs tabular-nums text-dim">{step + 1} of {tips.length}</span>
              {step > 0 && <Button size="sm" variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
              <Button ref={nextButton} size="sm" variant="accent" onClick={() => step === tips.length - 1 ? onClose() : setStep(step + 1)}>
                {step === tips.length - 1 ? "Finish" : "Next"}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
