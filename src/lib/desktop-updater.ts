import type { DesktopUpdaterState } from "@/lib/desktop-bridge";

export type { DesktopUpdaterState } from "@/lib/desktop-bridge";

export function hasDesktopUpdater(): boolean {
  return typeof window !== "undefined" && typeof window.mellonDesktop?.updaterStatus === "function";
}

export async function getDesktopUpdaterState(): Promise<DesktopUpdaterState | null> {
  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;
  if (!bridge?.updaterStatus) return null;
  try {
    return await bridge.updaterStatus();
  } catch {
    return null;
  }
}

export async function checkDesktopUpdater(): Promise<DesktopUpdaterState | null> {
  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;
  if (!bridge?.checkForUpdater) return null;
  try {
    return await bridge.checkForUpdater();
  } catch {
    return null;
  }
}

export async function installDesktopUpdater(): Promise<DesktopUpdaterState | null> {
  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;
  if (!bridge?.installUpdater) return null;
  try {
    return await bridge.installUpdater();
  } catch {
    return null;
  }
}

export function subscribeDesktopUpdater(
  handler: (state: DesktopUpdaterState) => void,
): () => void {
  const bridge = typeof window !== "undefined" ? window.mellonDesktop : undefined;
  if (!bridge?.onUpdaterState) return () => {};
  try {
    return bridge.onUpdaterState(handler);
  } catch {
    return () => {};
  }
}

export function describeDesktopUpdaterState(state: DesktopUpdaterState | null): string {
  if (!state || !state.supported) return "Manual updates via GitHub Releases";
  switch (state.status) {
    case "checking":
      return "Checking…";
    case "available":
      return state.version ? `Update v${state.version} found` : "Update found";
    case "downloading":
      return typeof state.percent === "number"
        ? `Downloading ${state.percent}%…`
        : "Downloading update…";
    case "downloaded":
      return state.version ? `v${state.version} ready to install` : "Update ready to install";
    case "not-available":
      return "Up to date";
    case "error":
      return state.message ? `Update check failed: ${state.message}` : "Update check failed";
    case "idle":
    default:
      return "Auto-update enabled";
  }
}
