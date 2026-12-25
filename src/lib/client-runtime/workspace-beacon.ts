import type { WorkspaceSnapshotPayload } from "@/lib/wire";

export function flushWorkspaceBeacon(workspace: WorkspaceSnapshotPayload): void {
  if (typeof navigator === "undefined") return;
  try {
    const blob = new Blob([JSON.stringify({ workspace })], { type: "application/json" });
    navigator.sendBeacon("/api/workspace", blob);
  } catch {
    // Beacon is best-effort during page hide.
  }
}
