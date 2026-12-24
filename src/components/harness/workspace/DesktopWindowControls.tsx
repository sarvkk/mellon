"use client";

import * as React from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { THEME_CHANGE_EVENT } from "@/lib/theme-presets";

const subscribeNever = () => () => {};

function getDesktopStateSnapshot(): { isDesktop: boolean; platform: string | null; customTitlebar: boolean } {
  if (typeof window === "undefined") {
    return { isDesktop: false, platform: null, customTitlebar: false };
  }
  const bridge = window.mellonDesktop;
  if (!bridge?.isDesktop) {
    return { isDesktop: false, platform: null, customTitlebar: false };
  }
  return {
    isDesktop: true,
    platform: bridge.platform || "linux",
    customTitlebar: Boolean(bridge.customTitlebar),
  };
}

const SERVER_DESKTOP_SNAPSHOT = { isDesktop: false, platform: null, customTitlebar: false };
let cachedDesktopSnapshot: { isDesktop: boolean; platform: string | null; customTitlebar: boolean } | null = null;

function getCachedDesktopStateSnapshot() {
  if (typeof window === "undefined") return SERVER_DESKTOP_SNAPSHOT;
  if (!cachedDesktopSnapshot) {
    cachedDesktopSnapshot = getDesktopStateSnapshot();
  }
  return cachedDesktopSnapshot;
}

export function useDesktopPlatform() {
  const state = React.useSyncExternalStore(
    subscribeNever,
    getCachedDesktopStateSnapshot,
    () => SERVER_DESKTOP_SNAPSHOT,
  );
  return {
    isDesktop: state.isDesktop,
    isMacDesktop: state.platform === "darwin",
    showCustomControls: state.isDesktop && state.customTitlebar && state.platform !== "darwin",
    platform: state.platform,
  };
}

let macFullScreen = false;
let macFullScreenUnsub: (() => void) | undefined;
const macFullScreenListeners = new Set<() => void>();

function applyMacFullScreen(value: boolean) {
  macFullScreen = value;
  if (typeof document !== "undefined") {
    document.body.toggleAttribute("data-window-fullscreen", value);
    document.body.toggleAttribute("data-mac-window-buttons", !value);
  }
  for (const listener of macFullScreenListeners) listener();
}

function subscribeMacFullScreen(listener: () => void) {
  macFullScreenListeners.add(listener);
  if (macFullScreenListeners.size === 1 && typeof window !== "undefined") {
    const bridge = window.mellonDesktop;
    if (bridge?.platform === "darwin") {
      bridge.isWindowFullScreen?.().then((value) => applyMacFullScreen(Boolean(value))).catch(() => {});
      macFullScreenUnsub = bridge.onWindowFullScreenChange?.((value) => applyMacFullScreen(Boolean(value)));
    }
  }
  return () => {
    macFullScreenListeners.delete(listener);
    if (macFullScreenListeners.size === 0) {
      macFullScreenUnsub?.();
      macFullScreenUnsub = undefined;
      applyMacFullScreen(false);
    }
  };
}

export function useMacTrafficLightInset() {
  const { isMacDesktop } = useDesktopPlatform();
  React.useSyncExternalStore(
    subscribeMacFullScreen,
    () => macFullScreen,
    () => false,
  );
  // Traffic lights stay in the custom header in both windowed and fullscreen
  // modes, matching T3 Code. Fullscreen still needs the left inset.
  return isMacDesktop;
}

export function handleTitlebarDoubleClick(e: React.MouseEvent<HTMLElement>) {
  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;
  if (!bridge?.isDesktop || !bridge.toggleMaximizeWindow) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest("button, a, input, select, textarea, [role='button'], [data-no-drag='true']")) {
    return;
  }
  void bridge.toggleMaximizeWindow().catch(() => {});
}

export function DesktopWindowControls({ hasLeadingActions = false }: { hasLeadingActions?: boolean }) {
  const { isDesktop, showCustomControls } = useDesktopPlatform();
  const [maximized, setMaximized] = React.useState(false);

  // Keep the Electron BrowserWindow background color synced with the active theme
  // so window edges, resize repaint, and next launch match light/dark presets.
  React.useEffect(() => {
    if (!isDesktop) return;
    const bridge = window.mellonDesktop;
    if (!bridge?.setWindowTheme) return;

    const syncTheme = () => {
      const root = document.documentElement;
      const computedBg =
        getComputedStyle(document.body).backgroundColor ||
        getComputedStyle(root).getPropertyValue("--bg").trim();
      const dark = root.classList.contains("dark");
      if (computedBg) {
        void bridge.setWindowTheme?.({ backgroundColor: computedBg, dark }).catch(() => {});
      }
    };

    syncTheme();
    const observer = new MutationObserver(() => syncTheme());
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
    window.addEventListener(THEME_CHANGE_EVENT, syncTheme);
    return () => {
      observer.disconnect();
      window.removeEventListener(THEME_CHANGE_EVENT, syncTheme);
    };
  }, [isDesktop]);

  React.useEffect(() => {
    if (!showCustomControls) return;
    const bridge = window.mellonDesktop;
    let active = true;
    bridge?.isWindowMaximized?.().then((value) => {
      if (active) setMaximized(Boolean(value));
    }).catch(() => {});
    const unsubscribe = bridge?.onWindowMaximizedChange?.((value) => {
      setMaximized(Boolean(value));
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [showCustomControls]);

  if (!showCustomControls) return null;

  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;

  return (
    <div
      className={
        hasLeadingActions
          ? "ml-1 flex shrink-0 items-center gap-1 border-l border-line pl-2.5"
          : "flex shrink-0 items-center gap-1"
      }
      data-no-drag="true"
    >
      <button
        type="button"
        onClick={() => void bridge?.minimizeWindow?.().catch(() => {})}
        aria-label="Minimize window"
        title="Minimize"
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-dim transition-colors hover:bg-panel-2 hover:text-ink"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void bridge?.toggleMaximizeWindow?.().catch(() => {})}
        aria-label={maximized ? "Restore window" : "Maximize window"}
        title={maximized ? "Restore" : "Maximize"}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-dim transition-colors hover:bg-panel-2 hover:text-ink"
      >
        {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={() => void bridge?.closeWindow?.().catch(() => {})}
        aria-label="Close window"
        title="Close"
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-dim transition-colors hover:bg-danger/15 hover:text-danger"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
