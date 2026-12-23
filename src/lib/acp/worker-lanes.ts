/**
 * Per-lane serialized execution with isolated control operations. A provider
 * turn that hangs inside its lane can never queue behind, or be queued behind,
 * abort/permission/track-switch control work.
 */
export class WorkerLanePool {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly depths = new Map<string, number>();

  /** Runs `task` serialized behind earlier work in `lane`. Distinct lanes run independently. */
  run<T>(lane: string, task: () => Promise<T> | T): Promise<T> {
    this.depths.set(lane, (this.depths.get(lane) ?? 0) + 1);
    const previous = this.tails.get(lane) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(task);
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(lane, settled);
    void settled.finally(() => {
      if (this.tails.get(lane) === settled) this.tails.delete(lane);
      const next = (this.depths.get(lane) ?? 1) - 1;
      if (next <= 0) this.depths.delete(lane);
      else this.depths.set(lane, next);
    });
    return result;
  }

  /**
   * Control lane for cancel/permission/track switching. Never waits on a turn
   * lane; tasks still execute within a microtask so synchronous handlers stay
   * responsive even if a provider call hangs.
   */
  control<T>(task: () => Promise<T> | T): Promise<T> {
    return Promise.resolve().then(task);
  }

  pending(lane: string): number {
    return this.depths.get(lane) ?? 0;
  }
}

const GLOBAL_LANES_KEY = "__mellon_worker_lanes_v1__";

export function getWorkerLanes(): WorkerLanePool {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_LANES_KEY]) {
    g[GLOBAL_LANES_KEY] = new WorkerLanePool();
  }
  return g[GLOBAL_LANES_KEY] as WorkerLanePool;
}
