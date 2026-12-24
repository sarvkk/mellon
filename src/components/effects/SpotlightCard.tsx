"use client";

import { cn } from "@/lib/utils";

export function SpotlightCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-line bg-panel transition-colors hover:border-line-strong motion-reduce:transition-none",
        className,
      )}
    >
      <div className="relative z-10">{children}</div>
    </div>
  );
}
