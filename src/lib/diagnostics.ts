import type { AcpBinaryStatus } from "@/lib/acp/protocol";
import { listLogFiles, readRecentLogs, getLogDir, getLogFilePath } from "@/lib/logger";
import { getSecretBackend } from "@/lib/secrets";

export interface DiagnosticsSnapshot {
  generatedAt: string;
  app: { name: string; version: string };
  system: {
    platform: string;
    arch: string;
    nodeVersion: string;
    pid: number;
    uptimeSeconds: number;
    cwd: string;
  };
  memory: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    externalBytes: number;
  };
  runtime: {
    sessionTokenConfigured: boolean;
    secretBackend: string;
    logDir: string;
    logFile: string;
  };
  agents: AcpBinaryStatus[];
  logFiles: { name: string; bytes: number; modifiedAt: string }[];
  recentLogs: string[];
}

export function formatDiagnosticsText(snapshot: DiagnosticsSnapshot): string {
  const lines: string[] = [];
  lines.push(`Mellon diagnostics (${snapshot.generatedAt})`);
  lines.push(`App: ${snapshot.app.name} v${snapshot.app.version}`);
  lines.push(
    `System: ${snapshot.system.platform}/${snapshot.system.arch} · Node ${snapshot.system.nodeVersion} · pid ${snapshot.system.pid} · uptime ${snapshot.system.uptimeSeconds.toFixed(1)}s`,
  );
  lines.push(
    `Memory: rss ${(snapshot.memory.rssBytes / 1024 / 1024).toFixed(1)} MB · heap ${(snapshot.memory.heapUsedBytes / 1024 / 1024).toFixed(1)}/${(snapshot.memory.heapTotalBytes / 1024 / 1024).toFixed(1)} MB`,
  );
  lines.push(
    `Security: sessionToken=${snapshot.runtime.sessionTokenConfigured ? "configured" : "off"} · secrets=${snapshot.runtime.secretBackend}`,
  );
  lines.push(`Logs: ${snapshot.runtime.logDir}`);
  lines.push("Runtimes:");
  for (const agent of snapshot.agents) {
    lines.push(
      `  - ${agent.id}: ${agent.installed ? "installed" : "missing"}${agent.version ? ` (${agent.version})` : ""}${agent.path ? ` @ ${agent.path}` : ""}`,
    );
  }
  lines.push("Log files:");
  if (snapshot.logFiles.length === 0) lines.push("  (none)");
  for (const file of snapshot.logFiles) {
    lines.push(`  - ${file.name}: ${file.bytes} bytes (${file.modifiedAt})`);
  }
  lines.push("Recent logs:");
  for (const line of snapshot.recentLogs.slice(-80)) {
    lines.push(`  ${line}`);
  }
  return lines.join("\n");
}

export function buildDiagnosticsSnapshot(options: {
  version: string;
  agents: AcpBinaryStatus[];
}): DiagnosticsSnapshot {
  const mem = process.memoryUsage();
  return {
    generatedAt: new Date().toISOString(),
    app: { name: "Mellon", version: options.version },
    system: {
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      pid: process.pid,
      uptimeSeconds: process.uptime(),
      cwd: process.cwd(),
    },
    memory: {
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
      externalBytes: mem.external,
    },
    runtime: {
      sessionTokenConfigured: Boolean(process.env.MELLON_SESSION_TOKEN?.trim()),
      secretBackend: getSecretBackend(),
      logDir: getLogDir(),
      logFile: getLogFilePath(),
    },
    agents: options.agents,
    logFiles: listLogFiles(),
    recentLogs: readRecentLogs(120),
  };
}
