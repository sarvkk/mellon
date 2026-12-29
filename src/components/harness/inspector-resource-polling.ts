import type { ResourceSnapshot } from "@/lib/acp/resources";

export function pollInspectorResources(
  onSnapshot: (snapshot: ResourceSnapshot) => void,
  onError: (message: string) => void,
): () => void {
  let timer: number | undefined;
  let activeRequest: AbortController | undefined;

  async function load() {
    if (activeRequest || document.visibilityState !== "visible") return;
    const request = new AbortController();
    activeRequest = request;
    try {
      const response = await fetch("/api/acp/resources", { signal: request.signal });
      if (!response.ok) throw new Error("Resource probe failed");
      const snapshot: ResourceSnapshot = await response.json();
      if (!request.signal.aborted) onSnapshot(snapshot);
    } catch (err) {
      if (!request.signal.aborted) {
        onError(err instanceof Error ? err.message : "Resource probe failed");
      }
    } finally {
      if (activeRequest === request) activeRequest = undefined;
    }
  }

  function stop() {
    window.clearInterval(timer);
    timer = undefined;
    activeRequest?.abort();
    activeRequest = undefined;
  }

  function syncVisibility() {
    if (document.visibilityState !== "visible") {
      stop();
    } else if (timer === undefined) {
      void load();
      timer = window.setInterval(load, 2000);
    }
  }

  document.addEventListener("visibilitychange", syncVisibility);
  syncVisibility();
  return () => {
    document.removeEventListener("visibilitychange", syncVisibility);
    stop();
  };
}
