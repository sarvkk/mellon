import { X } from "lucide-react";
import type { WorkspaceShellContext } from "./workspace-types";

export function Continuation({ctx}: {ctx: WorkspaceShellContext}) {
  const item = ctx.continuation;
  if (!item) return null;
  return (
    <section aria-label="Continue studying" className="flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2">
      <button type="button" onClick={item.resume} className="min-w-0 flex-1 rounded-md p-1 text-left hover:bg-panel-2">
        <span className="block truncate text-sm font-medium">{item.action} <span className="font-normal text-dim">{item.title}</span></span>
        <span className="block truncate text-xs text-dim">{item.detail}</span>
        {item.error && <span role="alert" className="text-xs text-danger">{item.error}</span>}
      </button>
      <button type="button" aria-label="Dismiss continuation" onClick={item.dismiss} className="rounded-md p-2 hover:bg-panel-2"><X className="size-4" /></button>
    </section>
  );
}
