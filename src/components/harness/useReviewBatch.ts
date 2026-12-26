"use client";

import * as React from "react";
import { resumeBatch } from "@/lib/review-batch";
import type { TriagePlan } from "@/lib/knowledge-graph";

const changed = "mellon:review-progress";
export function reviewKey(projectId?: string) {
  return "mellon-review:v1:" + (projectId ?? "all");
}

export function notifyProgress() {
  window.dispatchEvent(new Event(changed));
}

function subscribe(update: () => void) {
  window.addEventListener(changed, update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener(changed, update);
    window.removeEventListener("storage", update);
  };
}

export function useReviewBatch(plan: TriagePlan, projectId?: string, trackOnly = false) {
  const raw = React.useSyncExternalStore(subscribe, () => {
    try { return trackOnly ? null : localStorage.getItem(reviewKey(projectId)); }
    catch { return null; }
  }, () => null);
  return React.useMemo(() => {
    if (!raw) return { ...plan, paused: false };
    try {
      const progress = resumeBatch(plan, JSON.parse(raw));
      const targets = progress.remaining.flatMap(id => plan.targets.filter(t => t.conceptId === id));
      return { ...plan, targets, paused: targets.length > 0 };
    } catch { return { ...plan, paused: false }; }
  }, [plan, raw]);
}
