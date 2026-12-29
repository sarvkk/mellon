import { X } from "lucide-react";
import type { WorkspaceShellContext } from "./workspace-types";

export function Continuation({ctx, compact = false}: {ctx: WorkspaceShellContext; compact?: boolean}) {
  const item = ctx.continuation;
  if (!item) return null;
  const question = item.question?.replace(/^Question:\s*/i, "");
  return (
    <section aria-label="Continue studying" className={compact ? "flex items-center gap-2 p-1" : "flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2"}>
      <button type="button" onClick={item.resume} className="min-w-0 flex-1 rounded-md p-1 text-left hover:bg-panel-2">
        <span className="flex items-baseline gap-2 text-xs">
          <span className="shrink-0 font-medium text-ink">{item.action}</span>
          <span className="truncate text-dim">{item.title}</span>
        </span>
        {question ? (
          <span className="mt-0.5 line-clamp-2 text-sm font-medium leading-snug text-ink">
            {question.split(/(`[^`\n]+`)/).map((part, index) =>
              index % 2 === 0 ? part : (
                <code key={index} className="rounded bg-panel-2 px-1 font-mono text-[0.9em]">
                  {part.slice(1, -1)}
                </code>
              ),
            )}
          </span>
        ) : item.detail && <span className="block truncate text-xs text-dim">{item.detail}</span>}
        {item.error && <span role="alert" className="text-xs text-danger">{item.error}</span>}
      </button>
      <button type="button" aria-label="Dismiss continuation" onClick={item.dismiss} className="rounded-md p-2 hover:bg-panel-2"><X className="size-4" /></button>
    </section>
  );
}
