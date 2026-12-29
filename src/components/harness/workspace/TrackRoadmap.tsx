import {
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  ListChecks,
} from "lucide-react";
import type { HarnessTurn } from "@/lib/acp/protocol";
import { studyHistory } from "@/lib/agent-handoff";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RoadmapEditor } from "./RoadmapEditor";
import { trackRoadmap, type Roadmap } from "@/lib/roadmap";

export function TrackRoadmap({
  turns,
  onSave,
}: {
  turns: HarnessTurn[];
  onSave: (id: string, plan: Roadmap) => void;
}) {
  const [editing, setEditing] = useState(false);
  const completed = studyHistory(turns);
  const plan = trackRoadmap(completed);
  if (!plan) return null;
  const steps = [
    ...plan.done,
    ...(plan.current ? [plan.current] : []),
    ...plan.next,
  ];
  return (
    <details
      key={turns[0]?.id}
      className="group/roadmap mb-2 rounded-xl border border-line bg-panel text-xs text-ink"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 hover:bg-panel-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <ListChecks aria-hidden className="size-4 shrink-0 text-brand" />
        <span className="font-medium">Roadmap</span>
        <span className="shrink-0 tabular-nums text-dim">
          {plan.done.length}/{steps.length}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {plan.current ?? "Complete"}
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-dim group-open/roadmap:rotate-180"
        />
      </summary>
      <div className="max-h-[30dvh] overflow-y-auto border-t border-line p-3 [overflow-wrap:anywhere]">
        <p className="mb-2 font-medium">{plan.goal}</p>
        <ol className="space-y-1">
          {steps.map((step, i) => {
            const done = i < plan.done.length;
            const active = step === plan.current;
            const Icon = done ? Check : active ? CircleDot : Circle;
            return (
              <li
                key={step}
                aria-current={active ? "step" : undefined}
                className={`flex items-start gap-2 py-1 ${active ? "font-medium text-brand" : "text-dim"}`}
              >
                <Icon
                  aria-hidden
                  className={`mt-px size-3.5 shrink-0 ${done ? "text-ok" : ""}`}
                />
                <span className="sr-only">
                  {done ? "Completed" : active ? "Current" : "Upcoming"}
                </span>
                {step}
              </li>
            );
          })}
        </ol>
        {plan.optional.length > 0 && (
          <p className="mt-2 border-t border-line pt-2 text-dim">
            <span className="mr-2 font-medium text-ink">Optional</span>
            {plan.optional.join(" · ")}
          </p>
        )}
      </div>
      <div className="flex justify-end border-t border-line p-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={turns.at(-1)?.isStreaming}
          onClick={() => setEditing(true)}
        >
          Edit roadmap
        </Button>
      </div>
      {editing && (
        <RoadmapEditor
          plan={plan}
          onClose={() => setEditing(false)}
          onSave={(value) => onSave(completed[completed.length - 1].id, value)}
        />
      )}
    </details>
  );
}
