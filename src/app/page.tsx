"use client";

import { navigateTabs } from "@/lib/tab-navigation";
import { retryPreferences } from "@/lib/preferences-sync";
import { toast } from "sonner";
import * as React from "react";
import {Button} from "@/components/ui/button";
import dynamic from "next/dynamic";
import {ErrorBoundary} from "@/components/harness/ErrorBoundary";
import {WorkspaceFeed} from "@/components/harness/workspace/WorkspaceFeed";
import {WorkspaceHeader} from "@/components/harness/workspace/WorkspaceHeader";
import {WorkspaceModals} from "@/components/harness/workspace/WorkspaceModals";
import {AnalyticsNotice} from "@/components/harness/AnalyticsConsent";
import {WorkspaceSidebar} from "@/components/harness/workspace/WorkspaceSidebar";
import {useMellonWorkspace} from "@/components/harness/workspace/useMellonWorkspace";
import {cn} from "@/lib/utils";

const MnemonicReaderPane = dynamic(
  () => import("@/components/harness/MnemonicReaderPane").then((m) => m.MnemonicReaderPane),
  { ssr: false },
);

export default function MellonPage() {
  const ws = useMellonWorkspace();
  const [mobileReaderPane, setMobileReaderPane] = React.useState<"reader" | "tutor">("reader");
  const readerOpen = Boolean(ws.shellContext.readerOpen);
  const activeMobilePane = readerOpen ? mobileReaderPane : "reader";

  if (ws.loadError) {
    return (
      <main className="app-shell grid place-items-center bg-canvas p-6 text-ink">
        <div className="max-w-md space-y-3">
          <h1 className="text-lg font-semibold">Could not open workspace</h1>
          <p role="alert" className="text-sm text-dim">{/unauthorized|session token/i.test(ws.loadError)
            ? "Open the pairing link from the Mellon server, then try again."
            : ws.loadError}</p>
          <Button variant="accent" onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </main>
    );
  }

  const failedScope = ws.saveErrors.workspace
    ? "workspace"
    : ws.saveErrors.draft
      ? "draft"
      : ws.saveErrors.preferences
        ? "preferences"
        : null;
  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(ws.runtime.recoverySnapshot(), null, 2));
      toast.success("Copied unsaved work to clipboard");
    } catch {
      toast.error("Could not copy to clipboard — use Download instead.");
    }
  };
  const downloadRecovery = () => {
    const blob = new Blob([JSON.stringify(ws.runtime.recoverySnapshot())], {type: "application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "mellon-recovery.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <ErrorBoundary>
      <div className="app-shell flex overflow-hidden bg-canvas text-ink">
        <WorkspaceSidebar ctx={ws.sidebarProps} narrow={ws.narrow} />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          <WorkspaceHeader ctx={ws.shellContext} />
          <AnalyticsNotice
            returning={Boolean(ws.modalContext.returning)}
            onOpenSettings={ws.modalContext.openAnalyticsSettings}
          />
          {failedScope && (
            <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2 text-sm">
              <span className="min-w-0 flex-auto break-words">
                <strong className="font-medium capitalize">{failedScope} sync:</strong>{" "}
                {ws.saveErrors[failedScope]}
              </span>
              <Button size="sm" variant="outline" onClick={() => void copyRecovery()}>Copy unsaved work</Button>
              <Button size="sm" variant="outline" onClick={downloadRecovery}>Download unsaved work</Button>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (failedScope === "preferences") {
                    retryPreferences();
                    toast.info("Retrying preference sync…");
                    return;
                  }
                  const res = await ws.runtime.retrySave(failedScope);
                  if (res.ok) toast.success(res.message ?? "Saved changes");
                  else toast.error(res.message ?? "Save still failed");
                }}
              >
                Retry save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
                Reload workspace
              </Button>
            </div>
          )}
          {ws.narrow && readerOpen && (
            <div
              role="tablist"
              onKeyDown={navigateTabs}
              aria-label="Split-pane mobile view"
              className="flex shrink-0 items-center gap-1 border-b border-line bg-panel px-3 py-1.5"
            >
              {(["reader", "tutor"] as const).map((pane) => (
                <button
                  key={pane}
                  type="button"
                  role="tab"
                  aria-selected={activeMobilePane === pane}
                  tabIndex={activeMobilePane === pane ? 0 : -1}
                  onClick={() => setMobileReaderPane(pane)}
                  className={cn(
                    "flex-1 rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                    activeMobilePane === pane
                      ? "bg-brand-soft text-ink"
                      : "text-dim hover:text-ink",
                  )}
                >
                  {pane === "reader" ? "Reader" : "Tutor"}
                </button>
              ))}
            </div>
          )}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {readerOpen && (
              <div
                className={cn(
                  "h-full shrink-0 md:w-[44%] md:max-w-[560px]",
                  ws.narrow
                    ? activeMobilePane === "reader"
                      ? "w-full"
                      : "hidden"
                    : "w-full",
                )}
              >
                <MnemonicReaderPane
                  key={ws.shellContext.activeProject?.id ?? "all"}
                  lastReading={ws.shellContext.lastReading}
                  recipient={ws.shellContext.recipient}
                  initialReading={ws.shellContext.readerStart}
                  onReading={ws.shellContext.rememberReader}
                  projectPath={ws.shellContext.activeProject?.path}
                  projectName={ws.shellContext.activeProject?.name}
                  activeTrackId={ws.shellContext.activeSessionId}
                  turns={ws.shellContext.turns}
                  onClose={() => {
                    ws.shellContext.clearReaderStart();
                    setMobileReaderPane("reader");
                    ws.shellContext.setReaderOpen?.(false);
                  }}
                  onLaunchCheckpoint={(mode, prompt) => {
                    if (ws.shellContext.isStreaming) {
                      toast("A turn is already running on this track.");
                      return false;
                    }
                    if (ws.narrow) setMobileReaderPane("tutor");
                    ws.shellContext.setLearningMode(mode);
                    void ws.shellContext.runPrompt(prompt, mode);
                    return true;
                  }}
                />
              </div>
            )}
            <div
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
                ws.narrow && readerOpen && activeMobilePane === "reader" && "hidden",
              )}
            >
              <WorkspaceFeed
                ctx={ws.shellContext}
                feedScrollRef={ws.feedScrollRef}
                isNearBottom={ws.isNearBottom}
                scrollToBottom={ws.scrollToBottom}
                scrollToTurn={ws.scrollToTurn}
                handleFeedScroll={ws.handleFeedScroll}
                promptBar={ws.promptBarProps}
              />
            </div>
          </div>
        </main>

        <WorkspaceModals ctx={ws.modalContext} />
      </div>
    </ErrorBoundary>
  );
}
