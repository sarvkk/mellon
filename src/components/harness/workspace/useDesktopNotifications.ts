"use client";

import * as React from "react";
import type { RuntimePermissionRequest } from "@/lib/client-runtime/types";
import { remind } from "@/lib/reminder";
import {
  areDesktopNotificationsEnabled,
  sendDesktopNotification,
} from "@/lib/desktop-notifications";

interface UseDesktopNotificationsParams {
  isStreaming: boolean;
  ready: boolean;
  project?: string;
  open: (value: boolean) => void;
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
}

export function useDesktopNotifications({
  isStreaming,
  ready,
  project,
  open,
  pendingPermissions,
}: UseDesktopNotificationsParams): void {
  const wasStreamingRef = React.useRef(false);
  const streamingStartedAtRef = React.useRef(0);
  const seenPermissionsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (!ready || !navigator.locks) return;
    const controller = new AbortController();
    let pending = false;
    const tick = () => {
      if (pending || controller.signal.aborted) return;
      pending = true;
      void navigator.locks
        .request("mellon-review", { signal: controller.signal }, () => {
          return remind(
            localStorage,
            project,
            () => !controller.signal.aborted && areDesktopNotificationsEnabled(),
            (count) =>
              sendDesktopNotification(
                count + (count === 1 ? " concept due" : " concepts due"),
                "Open the 60-second Micro-Drill",
                true,
              ),
          );
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };
    const show = () => open(true);
    window.addEventListener("mellon:open-review", show);
    tick();
    const timer = window.setInterval(tick, 60000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("mellon:open-review", show);
    };
  }, [ready, project, open]);

  React.useEffect(() => {
    if (isStreaming && !wasStreamingRef.current) {
      streamingStartedAtRef.current = Date.now();
    }
    if (!isStreaming && wasStreamingRef.current) {
      const elapsed = Date.now() - streamingStartedAtRef.current;
      wasStreamingRef.current = false;
      if (elapsed < 350) return;
      if (!document.hidden && document.hasFocus()) return;

      void sendDesktopNotification(
        "Mellon finished responding",
        "Your study response is ready.",
      );
    } else if (isStreaming) {
      wasStreamingRef.current = true;
    }
  }, [isStreaming]);

  React.useEffect(() => {
    const seen = seenPermissionsRef.current;
    const activeIds = new Set<string>();
    let newest: RuntimePermissionRequest | null = null;
    for (const requests of Object.values(pendingPermissions)) {
      for (const request of requests) {
        activeIds.add(request.requestId);
        if (!seen.has(request.requestId)) {
          seen.add(request.requestId);
          newest = request;
        }
      }
    }
    for (const id of Array.from(seen)) {
      if (!activeIds.has(id)) seen.delete(id);
    }
    if (!newest) return;
    if (!document.hidden && document.hasFocus()) return;

    void sendDesktopNotification(
      "Mellon needs approval",
      "An agent requested tool permission.",
    );
  }, [pendingPermissions]);
}
