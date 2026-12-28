"use client";

import { Reminder } from "./Reminder";
import { AnalyticsConsent } from "../AnalyticsConsent";
import * as React from "react";
import {ArrowUpRight, ChartColumn, Keyboard, Terminal} from "lucide-react";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";
import {
  areDesktopNotificationsEnabled,
  DESKTOP_NOTIFICATIONS_EVENT,
  setDesktopNotificationsEnabled,
} from "@/lib/desktop-notifications";
import {
  checkDesktopUpdater,
  describeDesktopUpdaterState,
  getDesktopUpdaterState,
  hasDesktopUpdater,
  installDesktopUpdater,
  subscribeDesktopUpdater,
  type DesktopUpdaterState,
} from "@/lib/desktop-updater";
import type {SettingsPanelContext} from "./settings-types";

export default function SystemPanel({ ctx }: { ctx: SettingsPanelContext }) {
  const { checkForUpdates, checkingUpdate, onOpenChange, onOpenInspector, onOpenUsage, releaseInfo, setSection, updateStatus } = ctx;
  const [diagnosticsBusy, setDiagnosticsBusy] = React.useState(false);
  const [logDir, setLogDir] = React.useState("");
  const [notificationsEnabled, setNotificationsEnabled] = React.useState(true);
  const [updaterState, setUpdaterState] = React.useState<DesktopUpdaterState | null>(null);
  const [updaterBusy, setUpdaterBusy] = React.useState(false);

  React.useEffect(() => {
    setNotificationsEnabled(areDesktopNotificationsEnabled());
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{enabled?: boolean}>).detail;
      if (typeof detail?.enabled === "boolean") setNotificationsEnabled(detail.enabled);
    };
    window.addEventListener(DESKTOP_NOTIFICATIONS_EVENT, onChange);
    return () => window.removeEventListener(DESKTOP_NOTIFICATIONS_EVENT, onChange);
  }, []);

  React.useEffect(() => {
    if (!hasDesktopUpdater()) return;
    let cancelled = false;
    void getDesktopUpdaterState().then((state) => {
      if (!cancelled && state) setUpdaterState(state);
    });
    const unsubscribe = subscribeDesktopUpdater((state) => {
      if (!cancelled) setUpdaterState(state);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const runUpdaterAction = async (action: "check" | "install") => {
    setUpdaterBusy(true);
    try {
      const next =
        action === "install"
          ? await installDesktopUpdater()
          : await checkDesktopUpdater();
      if (next) setUpdaterState(next);
      if (action === "check" && next?.supported) {
        if (next.status === "not-available") toast.success("Mellon is up to date");
        else if (next.status === "error" && next.message) toast.error(next.message);
        else if (next.status === "unsupported" && next.message) toast(next.message);
      } else if (action === "install" && next?.status === "error" && next.message) {
        toast.error(next.message);
      }
    } finally {
      setUpdaterBusy(false);
    }
  };

  const copyDiagnostics = async () => {
    setDiagnosticsBusy(true);
    try {
      const res = await fetch("/api/diagnostics");
      const data = (await res.json().catch(() => null)) as {
        text?: string;
        snapshot?: {runtime?: {logDir?: string}};
      } | null;
      if (!res.ok || !data?.text) throw new Error("Diagnostics request failed");
      setLogDir(data.snapshot?.runtime?.logDir || "");
      await navigator.clipboard.writeText(data.text);
      toast.success("Copied diagnostics");
    } catch {
      toast.error("Could not copy diagnostics");
    } finally {
      setDiagnosticsBusy(false);
    }
  };

  return (
    <>

              <div className="space-y-6">
                <AnalyticsConsent />
                <Reminder enabled={notificationsEnabled} />
                <section>
                  <h3 className="mb-2.5 text-[12.5px] font-medium text-ink">Diagnostics</h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenUsage();
                      }}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas/55 p-3.5 text-left transition-colors hover:border-line-strong hover:bg-panel-2/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                          <ChartColumn className="h-3.5 w-3.5 text-brand" strokeWidth={1.75} />
                          <span>Usage dashboard</span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-dim">
                          Tokens, spend, and context windows across runtimes.
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-dim transition-colors group-hover:text-ink" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenInspector();
                      }}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-line bg-canvas/55 p-3.5 text-left transition-colors hover:border-line-strong hover:bg-panel-2/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                          <Terminal className="h-3.5 w-3.5 text-brand" />
                          <span>ACP wire inspector</span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-dim">
                          Inspect live JSON-RPC frames per turn.
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-dim transition-colors group-hover:text-ink" />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas/55 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[11.5px] text-ink">Rolling logs &amp; diagnostics</p>
                      <p className="mt-0.5 truncate font-mono text-[10.5px] text-dim">
                        {logDir || "~/.mellon/logs"} · secrets, versions, runtimes, recent log tail
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const next = !notificationsEnabled;
                          setDesktopNotificationsEnabled(next);
                          setNotificationsEnabled(next);
                          toast(next ? "Desktop notifications on" : "Desktop notifications off");
                        }}
                        className="h-7 text-[11.5px]"
                      >
                        Notifications: {notificationsEnabled ? "On" : "Off"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={diagnosticsBusy}
                        onClick={() => void copyDiagnostics()}
                        className="h-7 text-[11.5px]"
                      >
                        {diagnosticsBusy ? "Collecting…" : "Copy diagnostics"}
                      </Button>
                    </div>
                  </div>
                </section>

                <section className="border-t border-line pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[12.5px] font-medium text-ink">Keyboard shortcuts</h3>
                      <p className="mt-0.5 text-[11.5px] text-dim">
                        Customize built-in bindings or create your own shortcuts.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSection("shortcuts")}
                      className="h-7 text-[11.5px]"
                    >
                      <Keyboard className="h-3.5 w-3.5" />
                      Manage shortcuts
                    </Button>
                  </div>
                </section>

                <section className="border-t border-line pt-5">
                  <h3 className="mb-2.5 text-[12.5px] font-medium text-ink">About Mellon</h3>
                  <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55 px-4 text-[12px]">
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Application</span>
                      <span className="font-medium text-ink">
                        Mellon™ · Agentic Learning Harness
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Website</span>
                      <a
                        href="https://mellonlab.space/"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink transition-colors hover:text-brand hover:underline"
                      >
                        mellonlab.space
                        <ArrowUpRight className="h-3 w-3 text-dim" />
                      </a>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Version</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-[11.5px] text-ink">
                          v{releaseInfo?.version ?? "—"}
                        </span>
                        {updateStatus?.hasUpdate && updateStatus.url ? (
                          <a
                            href={updateStatus.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-brand/50 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand hover:underline"
                          >
                            v{updateStatus.latestVersion} available
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={checkForUpdates}
                            disabled={checkingUpdate}
                            className="rounded border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-dim transition-colors hover:text-ink disabled:opacity-50"
                          >
                            {checkingUpdate
                              ? "Checking…"
                              : updateStatus?.checked
                                ? "Up to date"
                                : updateStatus?.error
                                  ? "Retry check"
                                  : "Check for updates"}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Desktop update</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-[11px] text-dim">
                          {describeDesktopUpdaterState(updaterState)}
                        </span>
                        {updaterState?.supported && updaterState.status === "downloaded" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={updaterBusy}
                            onClick={() => void runUpdaterAction("install")}
                            className="h-6 text-[11px]"
                          >
                            {updaterBusy ? "Restarting…" : "Restart to update"}
                          </Button>
                        ) : updaterState?.supported ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              updaterBusy ||
                              updaterState.status === "checking" ||
                              updaterState.status === "downloading"
                            }
                            onClick={() => void runUpdaterAction("check")}
                            className="h-6 text-[11px]"
                          >
                            {updaterState.status === "checking" ? "Checking…" : "Check for update"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">License &amp; brand</span>
                      <div className="flex items-center gap-3">
                        <a
                          href="https://github.com/sarvkk/mellon/blob/main/LICENSE"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink transition-colors hover:text-brand hover:underline"
                        >
                          MIT
                          <ArrowUpRight className="h-3 w-3 text-dim" />
                        </a>
                        <a
                          href="https://github.com/sarvkk/mellon/blob/main/TRADEMARK.md"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink transition-colors hover:text-brand hover:underline"
                        >
                          Trademark
                          <ArrowUpRight className="h-3 w-3 text-dim" />
                        </a>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Protocol</span>
                      <span className="font-mono text-[11.5px] text-ink">ACP v1 + v2 events</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <span className="text-dim">Supported runtimes</span>
                      <span className="text-right text-ink">
                        Antigravity, Claude Code, Codex, OpenCode, Copilot, Grok Build, Local (Ollama / llama.cpp), API (OpenRouter / OpenAI / Anthropic)
                      </span>
                    </div>
                  </div>
                </section>
              </div>
    </>
  );
}
