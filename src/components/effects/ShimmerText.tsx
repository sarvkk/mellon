import { cn } from "@/lib/utils";

export function ShimmerText({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-medium text-dim", className)}>{children}</span>;
}
