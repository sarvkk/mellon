import { cn } from "@/lib/utils";

export function ShimmerText({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-medium text-dim motion-reduce:animate-none motion-reduce:transition-none", className)}>{children}</span>;
}
