"use client";

import { Cpu, Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACP_AGENTS, type AcpAgentId } from "@/lib/acp/protocol";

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
            state === "working" ? "bg-ok" : "bg-brand",
          )}
        />
      )}
    </div>
  );
}

/**
 * Compact provider mark (or overlapping stack when a track uses multiple
 * providers). Ordered oldest -> latest so the most recent provider sits on top.
 */
export function AgentAvatarStack({
  agentIds,
  maxVisible = 3,
  className,
}: {
  agentIds: readonly AcpAgentId[];
  maxVisible?: number;
  className?: string;
}) {
  const unique: AcpAgentId[] = [];
  for (const id of agentIds) {
    const idx = unique.indexOf(id);
    if (idx !== -1) unique.splice(idx, 1);
    unique.push(id);
  }
  const visible = unique.slice(-Math.max(1, maxVisible));
  if (visible.length === 0) return null;

  const label = visible.map((id) => ACP_AGENTS[id]?.shortLabel ?? id).join(", ");
  const stacked = visible.length > 1;

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center",
        stacked && "-space-x-1.5",
        className,
      )}
    >
      {visible.map((id, idx) => {
        const asset = BRAND_ASSETS[id];
        return (
          <span
            key={id}
            style={{ zIndex: idx + 1 }}
            className={cn(
              "relative inline-flex h-4 w-4 shrink-0 items-center justify-center",
              stacked && "rounded-full bg-[var(--sidebar)] ring-[1.5px] ring-[var(--sidebar)]",
            )}
          >
            {asset ? (
              <img
                src={asset.src}
                alt=""
                aria-hidden="true"
                className={cn(
                  "h-3.5 w-3.5 object-contain select-none transition-opacity",
                  asset.invertInDark && "dark:invert",
                  stacked && idx < visible.length - 1
                    ? "opacity-45 group-hover:opacity-65"
                    : "opacity-65 group-hover:opacity-90",
                )}
              />
            ) : id === "local" ? (
              <Cpu className="h-3.5 w-3.5 text-dim/70 transition-colors group-hover:text-dim" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Globe className="h-3.5 w-3.5 text-dim/70 transition-colors group-hover:text-dim" strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
        );
      })}
    </span>
  );
}
