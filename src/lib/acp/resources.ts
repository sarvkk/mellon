import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { listPersistentAcpRuntimes } from "./acp-runtime";
import type { AcpAgentId } from "./protocol";

const execFileAsync = promisify(execFile);

export interface AcpProcessResource {
  agentId: AcpAgentId;
  cwd: string;
  pid: number;
  rssBytes: number | null;
}

export interface ResourceSnapshot {
  timestamp: string;
  host: {
    platform: string;
    arch: string;
    nodeVersion: string;
  };
  process: {
    pid: number;
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    externalBytes: number;
    uptimeSeconds: number;
  };
  acpRuntimes: AcpProcessResource[];
  totalAcpRssBytes: number;
  totalRssBytes: number;
}

/** Parses `VmRSS:    12345 kB` from Linux `/proc/<pid>/status`. */
export function parseProcStatusRssBytes(statusText: string): number | null {
  const match = statusText.match(/^VmRSS:\s+(\d+)\s+kB$/m);
  if (!match) return null;
  const kb = Number(match[1]);
  return Number.isFinite(kb) && kb >= 0 ? kb * 1024 : null;
}

/** Parses `ps -o rss= -p <pid>` output (KiB on Linux, KiB on macOS too). */
export function parsePsRssBytes(output: string): number | null {
  const first = output.trim().split(/\r?\n/)[0]?.trim() ?? "";
  if (!first) return null;
  const kb = Number(first);
  return Number.isFinite(kb) && kb >= 0 ? kb * 1024 : null;
}

export async function readProcessRssBytes(pid: number): Promise<number | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const parsed = parseProcStatusRssBytes(status);
    if (parsed !== null) return parsed;
  } catch {
    // Not Linux or process exited; try `ps`.
  }
  try {
    const { stdout } = await execFileAsync("ps", ["-o", "rss=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: 1500,
      windowsHide: true,
    });
    return parsePsRssBytes(stdout);
  } catch {
    return null;
  }
}

export interface RuntimePidEntry {
  agentId: AcpAgentId;
  cwd: string;
  pid: number | null;
}

export async function buildResourceSnapshot(options?: {
  runtimes?: RuntimePidEntry[];
  readRss?: (pid: number) => number | null | Promise<number | null>;
  now?: string;
}): Promise<ResourceSnapshot> {
  const readRss = options?.readRss ?? readProcessRssBytes;
  const mem = process.memoryUsage();
  const runtimes = options?.runtimes ?? [];
  const acpRuntimes: AcpProcessResource[] = [];
  let totalAcpRssBytes = 0;
  for (const runtime of runtimes) {
    if (runtime.pid === null || !Number.isInteger(runtime.pid) || runtime.pid <= 0) continue;
    const rssBytes = await readRss(runtime.pid);
    if (typeof rssBytes === "number") totalAcpRssBytes += rssBytes;
    acpRuntimes.push({
      agentId: runtime.agentId,
      cwd: runtime.cwd,
      pid: runtime.pid,
      rssBytes,
    });
  }
  return {
    timestamp: options?.now ?? new Date().toISOString(),
    host: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
    },
    process: {
      pid: process.pid,
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      externalBytes: mem.external,
      uptimeSeconds: process.uptime(),
    },
    acpRuntimes,
    totalAcpRssBytes,
    totalRssBytes: mem.rss + totalAcpRssBytes,
  };
}

export function getResourceSnapshot(): Promise<ResourceSnapshot> {
  const entries: RuntimePidEntry[] = listPersistentAcpRuntimes().map((runtime) => ({
    agentId: runtime.agentId,
    cwd: runtime.cwd,
    pid: runtime.childPid(),
  }));
  return buildResourceSnapshot({ runtimes: entries });
}
