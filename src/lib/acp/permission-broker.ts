export interface LivePermissionOption {
  optionId: string;
  kind?: string;
  name: string;
}

export interface LivePermissionRequest {
  requestId: string;
  sessionId?: string;
  title: string;
  description?: string;
  toolKind?: string;
  options: LivePermissionOption[];
}

interface PendingPermissionEntry {
  sessionId: string;
  resolve: (optionId: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const GLOBAL_PERMISSIONS_KEY = "__mellon_acp_permissions_v1__";

function getPendingPermissions(): Map<string, PendingPermissionEntry> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_PERMISSIONS_KEY]) {
    g[GLOBAL_PERMISSIONS_KEY] = new Map<string, PendingPermissionEntry>();
  }
  return g[GLOBAL_PERMISSIONS_KEY] as Map<string, PendingPermissionEntry>;
}

export function waitForPermissionDecision(
  requestId: string,
  sessionId: string,
  emit: () => void,
  timeoutMs = 120_000,
): Promise<string | null> {
  const map = getPendingPermissions();
  return new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => {
      if (!map.has(requestId)) return;
      map.delete(requestId);
      resolve(null);
    }, timeoutMs);
    map.set(requestId, {
      sessionId,
      timer,
      resolve: (optionId) => {
        clearTimeout(timer);
        resolve(optionId);
      },
    });
    emit();
  });
}

export function cancelPendingPermissionsForSession(sessionId: string): void {
  const map = getPendingPermissions();
  for (const [reqId, entry] of map.entries()) {
    if (entry.sessionId === sessionId) {
      map.delete(reqId);
      entry.resolve(null);
    }
  }
}

export function resolveAcpPermissionRequest(
  requestId: string,
  optionId: string | null,
): boolean {
  const map = getPendingPermissions();
  const entry = map.get(requestId);
  if (!entry) return false;
  map.delete(requestId);
  entry.resolve(optionId);
  return true;
}
