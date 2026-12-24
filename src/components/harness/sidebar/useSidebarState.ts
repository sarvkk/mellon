"use client";

import * as React from "react";
import type {StudySessionSummary} from "@/components/beautiful-ui/SidebarNav";

function formatLocalDateTimeInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MIN_SIDEBAR_WIDTH = 200;
const COLLAPSE_DRAG_THRESHOLD = 135;
const COLLAPSE_SNAP_IMMEDIATE = 96;
const DEFAULT_SIDEBAR_WIDTH = 264;
const MAX_SIDEBAR_WIDTH = 1100;

function maxSidebarWidth() {
  if (typeof window === "undefined") return 480;
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.min(window.innerWidth - 500, Math.floor(window.innerWidth * 0.5))));
}

function clampSidebarWidth(width: number) {
  return Math.min(maxSidebarWidth(), Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)));
}

/**
 * Extracted from SidebarNav.tsx: state for rename, snooze, collapsed sections, and sidebar width.
 */
export function useSidebarState(options?: { onCollapse?: () => void }) {
  const onCollapseRef = React.useRef(options?.onCollapse);
  onCollapseRef.current = options?.onCollapse;
  const [sidebarWidth, setSidebarWidth] = React.useState(DEFAULT_SIDEBAR_WIDTH);
  const [maximumWidth, setMaximumWidth] = React.useState(480);
  const [isResizing, setIsResizing] = React.useState(false);
  const [willCollapse, setWillCollapse] = React.useState(false);
  const sidebarWidthRef = React.useRef(DEFAULT_SIDEBAR_WIDTH);
  const [trackQuery, setTrackQuery] = React.useState("");
  const [archivedOpen, setArchivedOpen] = React.useState(false);
  const [settledOpen, setSettledOpen] = React.useState(false);
  const [snoozedOpen, setSnoozedOpen] = React.useState(false);
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [snoozingSession, setSnoozingSession] = React.useState<StudySessionSummary | null>(null);
  const [snoozeMode, setSnoozeMode] = React.useState<"duration" | "datetime">("duration");
  const [snoozeAmount, setSnoozeAmount] = React.useState("30");
  const [snoozeUnit, setSnoozeUnit] = React.useState<"minutes" | "hours" | "days">("minutes");
  const [snoozeDateTime, setSnoozeDateTime] = React.useState("");

  React.useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("mellon-sidebar-width:v1"));
      if (Number.isFinite(saved) && saved >= MIN_SIDEBAR_WIDTH) {
        const clamped = clampSidebarWidth(saved);
        setSidebarWidth(clamped);
        sidebarWidthRef.current = clamped;
      }
    } catch {
      // ignore
    }
    const onResize = () => {
      setMaximumWidth(maxSidebarWidth());
      const clamped = clampSidebarWidth(sidebarWidthRef.current);
      if (clamped !== sidebarWidthRef.current) {
        sidebarWidthRef.current = clamped;
        setSidebarWidth(clamped);
      }
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;
    let shouldCollapse = false;
    setIsResizing(true);
    setWillCollapse(false);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const cleanup = () => {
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
      sidebarWidthRef.current = startWidth;
      setSidebarWidth(startWidth);
      onCollapseRef.current?.();
    };

    const onMove = (moveEvent: PointerEvent) => {
      const rawWidth = startWidth + (moveEvent.clientX - startX);
      if (onCollapseRef.current && rawWidth <= COLLAPSE_SNAP_IMMEDIATE) {
        collapseNow();
        return;
      }
      shouldCollapse = Boolean(onCollapseRef.current) && rawWidth < COLLAPSE_DRAG_THRESHOLD;
      setWillCollapse(shouldCollapse);
      const next = clampSidebarWidth(rawWidth);
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    };

    const onUp = () => {
      if (shouldCollapse && onCollapseRef.current) {
        collapseNow();
        return;
      }
      cleanup();
      try {
        window.localStorage.setItem("mellon-sidebar-width:v1", String(sidebarWidthRef.current));
      } catch {
        // ignore
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const resetSidebarWidth = () => {
    const width = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    sidebarWidthRef.current = width;
    setSidebarWidth(width);
    try {
      window.localStorage.setItem("mellon-sidebar-width:v1", String(width));
    } catch {
      // ignore
    }
  };

  const startRename = (session: StudySessionSummary) => {
    setRenamingId(session.id);
    setRenameValue(session.title);
  };

  const startCustomSnooze = (session: StudySessionSummary) => {
    setSnoozingSession(session);
    setSnoozeMode("duration");
    setSnoozeAmount("30");
    setSnoozeUnit("minutes");
    setSnoozeDateTime(formatLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000)));
  };

  const resolvedSnoozeDate = React.useMemo(() => {
    if (!snoozingSession) return null;
    if (snoozeMode === "duration") {
      const amount = Number(snoozeAmount);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      const multiplier =
        snoozeUnit === "minutes"
          ? 60 * 1000
          : snoozeUnit === "hours"
            ? 60 * 60 * 1000
            : 24 * 60 * 60 * 1000;
      return new Date(Date.now() + Math.round(amount * multiplier));
    }
    if (!snoozeDateTime) return null;
    const parsed = new Date(snoozeDateTime);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) return null;
    return parsed;
  }, [snoozingSession, snoozeMode, snoozeAmount, snoozeUnit, snoozeDateTime]);

  return {
    sidebarWidth,
    setSidebarWidth,
    isResizing,
    willCollapse,
    minimumWidth: MIN_SIDEBAR_WIDTH,
    maximumWidth,
    resizeWithKeyboard(event: React.KeyboardEvent) {
      if (event.key === "Enter") return resetSidebarWidth();
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const width = clampSidebarWidth(sidebarWidthRef.current + (event.key === "ArrowRight" ? 16 : -16));
      sidebarWidthRef.current = width;
      setSidebarWidth(width);
      try {
        window.localStorage.setItem("mellon-sidebar-width:v1", String(width));
      } catch {
        // A session-only resize still works when storage is unavailable.
      }
    },
    startResize,
    resetSidebarWidth,
    trackQuery,
    setTrackQuery,
    archivedOpen,
    setArchivedOpen,
    settledOpen,
    setSettledOpen,
    snoozedOpen,
    setSnoozedOpen,
    renamingId,
    setRenamingId,
    renameValue,
    setRenameValue,
    startRename,
    snoozingSession,
    setSnoozingSession,
    snoozeMode,
    setSnoozeMode,
    snoozeAmount,
    setSnoozeAmount,
    snoozeUnit,
    setSnoozeUnit,
    snoozeDateTime,
    setSnoozeDateTime,
    startCustomSnooze,
    resolvedSnoozeDate,
  };
}
