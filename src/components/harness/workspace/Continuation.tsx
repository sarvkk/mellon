import { BookOpen, FlaskConical, History, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkspaceShellContext } from "./workspace-types";

export function Continuation({ctx, compact = false}: {ctx: WorkspaceShellContext; compact?: boolean}) {
  const item = ctx.continuation;
  if (!item) return null;
  const question = item.question?.replace(/^Question:\s*/i, "");
  const Icon = item.kind === "lab" ? FlaskConical : item.kind === "reader" ? BookOpen : History;
  return (
    <section aria-label="Continue studying" className={compact ? "py-1" : "mb-2"}>
      <div className={cn("flex items-center gap-0.5", !compact && "w-fit max-w-full rounded-full border border-line bg-panel p-0.5")}>
        <button type="button" onClick={item.resume}
          className={cn("flex h-7 min-w-0 items-center gap-2 px-2.5 text-left text-xs transition-colors hover:bg-panel-2", compact ? "flex-1 rounded-md" : "rounded-full")}>
          <Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
          <span className="shrink-0 font-medium text-ink">{item.action}</span>
          {/* The header already shows this track's title, so the question gets the room. */}
          <span className={question ? "sr-only" : "truncate text-dim"}>{item.title}</span>
          {question ? (
            <span className="truncate text-dim">
              {question.split(/(`[^`\n]+`)/).map((part, index) =>
                index % 2 === 0 ? part : (
                  <code key={index} className="rounded bg-panel-2 px-1 font-mono text-[0.9em]">
                    {part.slice(1, -1)}
                  </code>
                ),
              )}
            </span>
          ) : item.detail && <span className="hidden truncate text-dim sm:block">{item.detail}</span>}
        </button>
        <button type="button" aria-label="Dismiss continuation" onClick={item.dismiss}
          className={cn("inline-flex size-7 shrink-0 items-center justify-center text-dim transition-colors hover:bg-panel-2 hover:text-ink", compact ? "rounded-md" : "rounded-full")}>
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
      {item.error && <p role="alert" className="mt-1 px-2.5 text-xs text-danger">{item.error}</p>}
    </section>
  );
}
