"use client";

import { Cpu, Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AcpAgentId } from "@/lib/acp/protocol";

const BRAND_ASSETS: Partial<Record<AcpAgentId, { src: string; invertInDark?: boolean }>> = {
  agy: { src: "/brands/antigravity.svg" },
  claude: { src: "/brands/claude.svg" },
  codex: { src: "/brands/codex.svg", invertInDark: true },
  opencode: { src: "/brands/opencode.svg", invertInDark: true },
  copilot: { src: "/brands/copilot.svg", invertInDark: true },
  grok: { src: "/brands/grok.svg", invertInDark: true },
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
  const containerDims =
    size === "xs" ? "h-5 w-5" : size === "sm" ? "h-7 w-7" : "h-9 w-9";
  const iconDims =
    size === "xs" ? "h-4 w-4" : size === "sm" ? "h-5 w-5" : "h-6 w-6";

  const asset = BRAND_ASSETS[agentId];

  return (
    <div
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        containerDims,
        className,
      )}
    >
      {asset ? (
        <img
          src={asset.src}
          alt=""
          aria-hidden="true"
          className={cn(
            "object-contain select-none",
            iconDims,
            asset.invertInDark && "dark:invert",
          )}
        />
      ) : agentId === "local" ? (
        <Cpu className={cn(iconDims, "text-dim")} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Globe className={cn(iconDims, "text-dim")} strokeWidth={1.75} aria-hidden="true" />
      )}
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
