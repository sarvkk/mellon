"use client";

import { cn } from "@/lib/utils";
import type { AcpAgentId } from "@/lib/acp/protocol";

const LETTERS: Record<AcpAgentId, string> = {
  agy: "A",
  claude: "Cl",
  codex: "Cx",
  opencode: "OC",
  copilot: "Cp",
  local: "Lo",
  api: "API",
};

const TINTS: Record<AcpAgentId, string> = {
  agy: "border-[#6ba7d6]/30 bg-[#6ba7d6]/12 text-[#7db8e6]",
  claude: "border-[#d98a6c]/30 bg-[#d98a6c]/12 text-[#e09a7f]",
  codex: "border-[#59b896]/30 bg-[#59b896]/12 text-[#6cc6a5]",
  opencode: "border-[#5db5ad]/30 bg-[#5db5ad]/12 text-[#72c3bb]",
  copilot: "border-[#a28ad9]/30 bg-[#a28ad9]/12 text-[#b49fe3]",
  local: "border-[#c9a86a]/30 bg-[#c9a86a]/12 text-[#d4b67d]",
  api: "border-line-strong bg-panel-2 text-ink",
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
      ? "h-5 w-5 rounded-[5px] text-[9.5px] tracking-tight"
      : size === "sm"
        ? "h-7 w-7 rounded-md text-[11px] tracking-tight"
        : "h-10 w-10 rounded-lg text-[13px] tracking-tight";

  return (
    <div className={cn("relative inline-flex shrink-0 items-center justify-center", className)}>
      <span
        className={cn(
          "inline-flex items-center justify-center border font-mono font-semibold",
          TINTS[agentId] ?? TINTS.api,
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
