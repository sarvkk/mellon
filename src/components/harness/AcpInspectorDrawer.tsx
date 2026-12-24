"use client";

import * as React from "react";
import { Activity, ArrowDownLeft, ArrowUpRight, Cpu, Terminal } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { AcpBinaryStatus } from "@/lib/acp/protocol";
import type { ResourceSnapshot } from "@/lib/acp/resources";

function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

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
  const [resources, setResources] = React.useState<ResourceSnapshot | null>(null);
  const [resourceError, setResourceError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = () => {
      fetch("/api/acp/resources")
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Resource probe failed"))))
        .then((data: ResourceSnapshot) => {
          if (cancelled) return;
          setResources(data);
          setResourceError(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setResourceError(err instanceof Error ? err.message : "Resource probe failed");
        });
    };
    load();
    const timer = window.setInterval(load, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open]);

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
          <div className="space-y-4 md:col-span-1">
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-dim">
              <Cpu className="h-3 w-3" />
              Resource monitor
              <span className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] text-dim">
                <Activity className="h-2.5 w-2.5 text-ok" />
                live · 2s
              </span>
            </p>
            {resourceError ? (
              <p className="rounded-md border border-line bg-panel-2 px-2.5 py-2 text-[11px] text-danger">
                {resourceError}
              </p>
            ) : resources ? (
              <div className="divide-y divide-line overflow-hidden rounded-md border border-line text-[11px]">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-dim">Server process</span>
                  <span className="font-mono text-ink">
                    {formatBytes(resources.process.rssBytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-dim">JS heap</span>
                  <span className="font-mono text-ink">
                    {formatBytes(resources.process.heapUsedBytes)} /{" "}
                    {formatBytes(resources.process.heapTotalBytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-dim">ACP runtimes</span>
                  <span className="font-mono text-ink">
                    {resources.acpRuntimes.length} · {formatBytes(resources.totalAcpRssBytes)}
                  </span>
                </div>
                {resources.acpRuntimes.map((runtime) => (
                  <div
                    key={`${runtime.agentId}-${runtime.pid}-${runtime.cwd}`}
                    className="px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[11px] text-ink">
                        {runtime.agentId} · pid {runtime.pid}
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-dim">
                        {formatBytes(runtime.rssBytes)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-dim" title={runtime.cwd}>
                      {runtime.cwd}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-md border border-line bg-panel-2 px-2.5 py-2 text-[11px] text-dim">
                Sampling process and runtime memory…
              </p>
            )}
          </div>

          <div className="space-y-2">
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
