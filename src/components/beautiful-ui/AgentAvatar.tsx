"use client";

import { cn } from "@/lib/utils";
import type { AcpAgentId } from "@/lib/acp/protocol";

const LETTERS: Record<AcpAgentId, string> = {
  agy: "A",
  claude: "Cl",
  codex: "Cx",
  opencode: "O",
  copilot: "Cp",
  local: "Lo",
  api: "API",
};

export function AgentAvatar({
  agentId,
  state = "idle",
  size = "sm",
  className,
}: {
  agentId: AcpAgentId;
  state?: "idle" | "working" | "waiting";
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const dims =
    size === "xs"
      ? "h-5 w-5 rounded-[5px] text-[10px]"
      : size === "sm"
        ? "h-7 w-7 rounded-md text-xs"
        : "h-10 w-10 rounded-lg text-sm";

  return (
    <div className={cn("relative inline-flex shrink-0 items-center justify-center", className)}>
      <span
        className={cn(
          "inline-flex items-center justify-center border border-line bg-panel-2 font-mono font-medium text-ink",
          dims,
        )}
      >
        {LETTERS[agentId]}
      </span>
      {state !== "idle" && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full ring-2 ring-canvas",
            state === "working" ? "animate-pulse bg-ok" : "bg-brand",
          )}
        />
      )}
    </div>
  );
}
