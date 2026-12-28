"use client";

import type { HarnessTurn } from "@/lib/acp/protocol";
import { ThinkingTrace } from "./ThinkingTrace";
import { ToolChips } from "./ToolChips";
import { TaskPlan } from "./TaskPlan";

export function ActivityTimeline({ turn, onRunApprovedStep }: {
  turn: HarnessTurn;
  onRunApprovedStep: (title: string) => void;
}) {
  const entries = [
    ...turn.thinkingSteps.map(step => ({
      key: "thought-" + step.id,
      order: step.activityOrder,
      label: "Reasoning",
      content: (
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-dim [overflow-wrap:anywhere]">
          {step.label}
          {step.detail ? <span className="ml-2 font-mono text-[11px]">{step.detail}</span> : null}
        </p>
      ),
    })),
    ...turn.toolCalls.map(tool => ({
      key: "tool-" + tool.id,
      order: tool.activityOrder,
      label: "Tool",
      content: <ToolChips tools={[tool]} isStreaming={turn.isStreaming} />,
    })),
  ];
  if (turn.taskPlan) {
    entries.push({
      key: "plan",
      order: turn.taskPlan.activityOrder,
      label: "Plan",
      content: (
        <TaskPlan
          title={turn.taskPlan.title}
          initialSteps={turn.taskPlan.steps}
          onRunApprovedStep={onRunApprovedStep}
        />
      ),
    });
  }
  const grouped = entries.some(entry => entry.order == null);
  if (grouped) {
    return (
      <div className="mt-2 space-y-3 border-l border-line px-2 pl-3">
        <p className="text-xs text-dim">Saved activity grouped by type</p>
        <ThinkingTrace steps={turn.thinkingSteps} isStreaming={turn.isStreaming} />
        <ToolChips tools={turn.toolCalls} isStreaming={turn.isStreaming} />
        {turn.taskPlan && (
          <TaskPlan
            title={turn.taskPlan.title}
            initialSteps={turn.taskPlan.steps}
            onRunApprovedStep={onRunApprovedStep}
          />
        )}
      </div>
    );
  }
  entries.sort((a, b) => a.order! - b.order!);
  return (
    <div className="mt-2 max-h-[50vh] overflow-y-auto px-2 motion-safe:animate-in motion-safe:fade-in duration-150 ease-out">
      <ol aria-label="Turn activity" className="border-l border-line">
        {entries.map(entry => (
          <li
            key={entry.key}
            className="relative min-w-0 pb-3 pl-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 duration-150 ease-out"
          >
            <span aria-hidden className="absolute -left-1 top-1 size-2 rounded-full bg-brand ring-2 ring-canvas" />
            <span className="text-xs font-medium text-dim">{entry.label}</span>
            {entry.content}
          </li>
        ))}
      </ol>
    </div>
  );
}
