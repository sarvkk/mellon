"use client";

import * as React from "react";
import type { HarnessTurn } from "@/lib/acp/protocol";
import type { RuntimePermissionRequest } from "@/lib/client-runtime/types";
import { sendDesktopNotification } from "@/lib/desktop-notifications";

interface UseDesktopNotificationsParams {
  isStreaming: boolean;
  turns: HarnessTurn[];
  pendingPermissions: Record<string, RuntimePermissionRequest[]>;
}

/**
 * QOL: notify when a response finishes or an approval is needed while Mellon
 * is not focused (Electron main-process Notification or browser Notification).
 */
export function useDesktopNotifications({
  isStreaming,
  turns,
  pendingPermissions,
}: UseDesktopNotificationsParams): void {
  const wasStreamingRef = React.useRef(false);
  const streamingStartedAtRef = React.useRef(0);
  const seenPermissionsRef = React.useRef<Set<string>>(new Set());
  const latestPromptRef = React.useRef("");
  const lastTurn = turns[turns.length - 1];
  if (lastTurn?.prompt) latestPromptRef.current = lastTurn.prompt;

  React.useEffect(() => {
    if (isStreaming && !wasStreamingRef.current) {
      streamingStartedAtRef.current = Date.now();
    }
    if (!isStreaming && wasStreamingRef.current) {
      const elapsed = Date.now() - streamingStartedAtRef.current;
      wasStreamingRef.current = false;
      if (elapsed < 350) return;
      if (typeof document === "undefined") return;
      if (!document.hidden && document.hasFocus()) return;
      const prompt = latestPromptRef.current.trim().slice(0, 110);
      void sendDesktopNotification(
        "Mellon finished responding",
        prompt ? `Ready: ${prompt}` : "Your study response is ready.",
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
    if (typeof document === "undefined") return;
    if (!document.hidden && document.hasFocus()) return;
    const request = newest as RuntimePermissionRequest;
    void sendDesktopNotification(
      "Mellon needs approval",
      request.title || "An agent requested tool permission.",
    );
  }, [pendingPermissions]);
}
