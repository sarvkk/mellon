"use client";

import { Terminal, ArrowUpRight, ArrowDownLeft } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { AcpBinaryStatus } from "@/lib/acp/protocol";

export function AcpInspectorDrawer({
  open,
  onOpenChange,
  wireEvents,
  agentStatuses,
  cwd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wireEvents: { timestamp: string; direction: "out" | "in"; payload: unknown }[];
  agentStatuses: AcpBinaryStatus[];
  cwd: string;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} swipeDirection="down" showSwipeHandle>
      <DrawerContent className="max-h-[82vh] border-t border-line bg-panel text-ink">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-dim" />
            <DrawerTitle className="text-[13px] font-medium">Wire inspector</DrawerTitle>
            <DrawerDescription className="sr-only">
              Inspect detected ACP runtimes and recent JSON-RPC frames exchanged over stdio.
            </DrawerDescription>
          </div>
          <span className="truncate font-mono text-[11px] text-dim">cwd: {cwd || "."}</span>
        </div>

        <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto p-5 md:grid-cols-3">
          <div className="space-y-2 md:col-span-1">
            <p className="text-[11px] font-medium text-dim">Detected runtimes</p>
            <div className="divide-y divide-line overflow-hidden rounded-md border border-line">
              {agentStatuses.map((st) => (
                <div key={st.id} className="px-3 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-ink">
                      <span
                        className={
                          st.installed
                            ? "h-1.5 w-1.5 rounded-full bg-ok"
                            : "h-1.5 w-1.5 rounded-full border border-line-strong"
                        }
                      />
                      {st.command}
                    </span>
                    <span className="font-mono text-[10px] text-dim">
                      {st.installed ? st.version || "ready" : "not found"}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-mono text-[10px] text-dim" title={st.path}>
                    {st.path || "Not installed"}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 md:col-span-2">
            <p className="text-[11px] font-medium text-dim">
              JSON-RPC frames <span className="font-mono">{wireEvents.length}</span>
            </p>
            <div className="max-h-80 overflow-y-auto rounded-md border border-line bg-panel-2 p-3 font-mono text-[11px] leading-relaxed text-ink">
              {wireEvents.length === 0 ? (
                <p className="text-dim">Send a prompt to inspect live JSON-RPC frames.</p>
              ) : (
                wireEvents.map((ev, i) => (
                  <div key={i} className="border-b border-line pb-2 mb-2 last:border-b-0 last:mb-0 last:pb-0">
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] text-dim">
                      {ev.direction === "out" ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownLeft className="h-3 w-3" />
                      )}
                      <span>{ev.direction === "out" ? "client → agent" : "agent → client"}</span>
                      <span className="ml-auto">{ev.timestamp.slice(11, 19)}</span>
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap text-ink">
                      {JSON.stringify(ev.payload, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
