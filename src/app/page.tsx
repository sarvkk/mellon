"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {ErrorBoundary} from "@/components/harness/ErrorBoundary";
import {WorkspaceFeed} from "@/components/harness/workspace/WorkspaceFeed";
import {WorkspaceHeader} from "@/components/harness/workspace/WorkspaceHeader";
import {WorkspaceModals} from "@/components/harness/workspace/WorkspaceModals";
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

  return (
    <ErrorBoundary>
      <div className="app-shell flex overflow-hidden bg-canvas text-ink">
        <WorkspaceSidebar ctx={ws.sidebarProps} narrow={ws.narrow} />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          <WorkspaceHeader ctx={ws.shellContext} />
          {ws.narrow && readerOpen && (
            <div
              role="tablist"
              aria-label="Split-pane mobile view"
              className="flex shrink-0 items-center gap-1 border-b border-line bg-panel px-3 py-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeMobilePane === "reader"}
                onClick={() => setMobileReaderPane("reader")}
                className={cn(
                  "flex-1 rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                  activeMobilePane === "reader"
                    ? "bg-brand-soft font-medium text-ink"
                    : "text-dim hover:text-ink",
                )}
              >
                Reader
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMobilePane === "tutor"}
                onClick={() => setMobileReaderPane("tutor")}
                className={cn(
                  "flex-1 rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                  activeMobilePane === "tutor"
                    ? "bg-brand-soft font-medium text-ink"
                    : "text-dim hover:text-ink",
                )}
              >
                Tutor
              </button>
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
                  projectPath={ws.shellContext.activeProject?.path}
                  projectName={ws.shellContext.activeProject?.name}
                  activeTrackId={ws.shellContext.activeSessionId}
                  turns={ws.shellContext.turns}
                  onClose={() => {
                    setMobileReaderPane("reader");
                    ws.shellContext.setReaderOpen?.(false);
                  }}
                  onLaunchCheckpoint={(mode, prompt) => {
                    if (ws.narrow) setMobileReaderPane("tutor");
                    ws.shellContext.setLearningMode(mode);
                    void ws.shellContext.runPrompt(prompt, mode);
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
