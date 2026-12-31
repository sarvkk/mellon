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

const READER_WIDTH_STORAGE_KEY = "mellon-reader-width:v1";
const MIN_READER_WIDTH = 280;
const DEFAULT_READER_WIDTH = 480;
const MAX_READER_WIDTH = 1100;
const READER_MIN_TUTOR_WIDTH = 320;
const READER_COLLAPSE_THRESHOLD = 160;
const READER_COLLAPSE_IMMEDIATE = 110;

function maxReaderWidthFor(containerWidth: number) {
  if (containerWidth <= 0) return MAX_READER_WIDTH;
  return Math.min(
    MAX_READER_WIDTH,
    Math.max(
      MIN_READER_WIDTH,
      Math.min(containerWidth - READER_MIN_TUTOR_WIDTH, Math.floor(containerWidth * 0.72)),
    ),
  );
}

function clampReaderWidth(width: number, containerWidth: number) {
  return Math.min(maxReaderWidthFor(containerWidth), Math.max(MIN_READER_WIDTH, Math.round(width)));
}

function ResizableReaderPane({
  containerRef,
  narrow,
  activeMobilePane,
  onCollapse,
  children,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  narrow: boolean;
  activeMobilePane: "reader" | "tutor";
  onCollapse: () => void;
  children: React.ReactNode;
}) {
  const onCollapseRef = React.useRef(onCollapse);
  onCollapseRef.current = onCollapse;
  const [readerWidth, setReaderWidth] = React.useState(DEFAULT_READER_WIDTH);
  const [maximumWidth, setMaximumWidth] = React.useState(MAX_READER_WIDTH);
  const [isResizing, setIsResizing] = React.useState(false);
  const [willCollapse, setWillCollapse] = React.useState(false);
  const widthRef = React.useRef(DEFAULT_READER_WIDTH);
  const dragCleanupRef = React.useRef<(() => void) | null>(null);

  const measureContainer = React.useCallback(
    () => containerRef.current?.clientWidth || window.innerWidth,
    [containerRef],
  );

  React.useEffect(() => {
    const initialContainer = measureContainer();
    try {
      const saved = Number(window.localStorage.getItem(READER_WIDTH_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_READER_WIDTH) {
        const clamped = clampReaderWidth(saved, initialContainer);
        widthRef.current = clamped;
        setReaderWidth(clamped);
      }
    } catch {
      // ignore storage errors
    }

    const syncBounds = () => {
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      if (containerWidth <= 0) return;
      setMaximumWidth(maxReaderWidthFor(containerWidth));
      const clamped = clampReaderWidth(widthRef.current, containerWidth);
      if (clamped !== widthRef.current) {
        widthRef.current = clamped;
        setReaderWidth(clamped);
      }
    };

    syncBounds();
    const el = containerRef.current;
    const observer = typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(syncBounds) : null;
    if (observer && el) observer.observe(el);
    window.addEventListener("resize", syncBounds);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncBounds);
      dragCleanupRef.current?.();
    };
  }, [containerRef, measureContainer]);

  const persistWidth = (width: number) => {
    try {
      window.localStorage.setItem(READER_WIDTH_STORAGE_KEY, String(width));
    } catch {
      // ignore storage errors
    }
  };

  const resetReaderWidth = () => {
    const width = clampReaderWidth(DEFAULT_READER_WIDTH, measureContainer());
    widthRef.current = width;
    setReaderWidth(width);
    persistWidth(width);
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startWidth = widthRef.current;
    let shouldCollapse = false;
    setIsResizing(true);
    setWillCollapse(false);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const cleanup = () => {
      dragCleanupRef.current = null;
      setIsResizing(false);
      setWillCollapse(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    const collapseNow = () => {
      cleanup();
      widthRef.current = startWidth;
      setReaderWidth(startWidth);
      onCollapseRef.current();
    };

    const onMove = (moveEvent: PointerEvent) => {
      const rawWidth = startWidth + (moveEvent.clientX - startX);
      if (rawWidth <= READER_COLLAPSE_IMMEDIATE) {
        collapseNow();
        return;
      }
      shouldCollapse = rawWidth < READER_COLLAPSE_THRESHOLD;
      setWillCollapse(shouldCollapse);
      const next = clampReaderWidth(rawWidth, measureContainer());
      widthRef.current = next;
      setReaderWidth(next);
    };

    const onUp = () => {
      if (shouldCollapse) {
        collapseNow();
        return;
      }
      cleanup();
      persistWidth(widthRef.current);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const resizeWithKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === "Home") {
      event.preventDefault();
      resetReaderWidth();
      return;
    }
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = clampReaderWidth(
      widthRef.current + (event.key === "ArrowRight" ? 16 : -16),
      measureContainer(),
    );
    widthRef.current = next;
    setReaderWidth(next);
    persistWidth(next);
  };

  return (
    <div
      style={narrow ? undefined : { width: `${readerWidth}px` }}
      className={cn(
        "relative h-full shrink-0",
        narrow
          ? activeMobilePane === "reader"
            ? "w-full"
            : "hidden"
          : cn(!isResizing && "transition-[width,opacity] duration-150", willCollapse && "opacity-55"),
      )}
    >
      {!narrow && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize mnemonic reader"
          tabIndex={0}
          aria-valuenow={readerWidth}
          aria-valuemin={MIN_READER_WIDTH}
          aria-valuemax={maximumWidth}
          onKeyDown={resizeWithKeyboard}
          title="Drag to resize or pull left to collapse (double-click to reset)"
          onPointerDown={startResize}
          onDoubleClick={resetReaderWidth}
          className={cn(
            "absolute top-0 -right-[3px] bottom-0 z-20 w-[6px] cursor-col-resize touch-none transition-colors",
            willCollapse ? "bg-danger/70" : isResizing ? "bg-brand/60" : "hover:bg-brand/35",
          )}
        />
      )}
      {children}
    </div>
  );
}

export default function MellonPage() {
  const ws = useMellonWorkspace();
  const [mobileReaderPane, setMobileReaderPane] = React.useState<"reader" | "tutor">("reader");
  const splitContainerRef = React.useRef<HTMLDivElement>(null);
  const readerOpen = Boolean(ws.shellContext.readerOpen);
  const activeMobilePane = readerOpen ? mobileReaderPane : "reader";
  const closeReader = React.useCallback(() => {
    ws.shellContext.clearReaderStart();
    setMobileReaderPane("reader");
    ws.shellContext.setReaderOpen?.(false);
  }, [ws.shellContext]);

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
          <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
            {readerOpen && (
              <ResizableReaderPane
                containerRef={splitContainerRef}
                narrow={ws.narrow}
                activeMobilePane={activeMobilePane}
                onCollapse={closeReader}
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
                  onClose={closeReader}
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
              </ResizableReaderPane>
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
