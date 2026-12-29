"use client";

import * as React from "react";
import { Popover } from "@base-ui/react/popover";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const tips = [
  ["prompt", "Start with a question", "Type a topic here. Use / to choose how you want to study it."],
  ["model", "Choose your agent and model", "Open the model picker to change who answers your next question."],
  ["track", "Keep topics separate", "Use New track in the sidebar to start a fresh conversation without losing this one."],
] as const;

export function WorkspaceTour({ paused, onClose }: { paused: boolean; onClose: () => void }) {
  const [step, setStep] = React.useState(0);
  const [target, title, body] = tips[step];
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (paused) return;
    const locate = () => {
      const element = document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
      const rect = element?.getBoundingClientRect();
      setAnchor(rect && rect.width && rect.right > 0 && rect.left < innerWidth
        ? element : document.querySelector<HTMLElement>('[data-tour="prompt"]'));
    };
    locate();
    window.addEventListener("resize", locate);
    return () => window.removeEventListener("resize", locate);
  }, [target, paused]);
  if (paused || !anchor) return null;
  return (
    <Popover.Root open modal={false} onOpenChange={(open, details) => {
      if (open) return;
      if (details.reason === "escape-key") onClose();
      else details.cancel();
    }}>
      <Popover.Portal>
        <Popover.Positioner anchor={anchor} side={anchor.dataset.tour === "track" ? "right" : "bottom"} sideOffset={10} className="z-50">
          <Popover.Popup initialFocus={false} finalFocus={false} className="w-[min(320px,90vw)] rounded-xl border border-line bg-panel p-4 text-ink shadow-lg outline-none">
            <Popover.Arrow className="size-2.5 rotate-45 bg-panel data-[side=top]:-bottom-1 data-[side=right]:-left-1 data-[side=bottom]:-top-1" />
            <div className="flex items-center justify-between">
              <Popover.Title className="text-sm font-medium">{title}</Popover.Title>
              <Button size="icon-sm" variant="ghost" aria-label="Close tour" onClick={onClose}><X /></Button>
            </div>
            <Popover.Description className="mt-1 text-xs leading-relaxed text-dim">{body}</Popover.Description>
            <div className="mt-4 flex items-center gap-2">
              <span className="mr-auto text-xs text-dim">{step + 1} of {tips.length}</span>
              {step > 0 && <Button size="sm" variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
              <Button size="sm" variant="accent" onClick={() => step === tips.length - 1 ? onClose() : setStep(step + 1)}>
                {step === tips.length - 1 ? "Finish" : "Next"}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
