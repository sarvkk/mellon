import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

const DEFAULT_MAX_BYTES = 1_000_000;
const DEFAULT_KEEP_FILES = 3;
const RING_CAPACITY = 500;

interface RingEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
}

const ring: RingEntry[] = [];

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function getLogDir(): string {
  return process.env.MELLON_LOG_DIR?.trim() || path.join(os.homedir(), ".mellon", "logs");
}

export function getLogFilePath(): string {
  return path.join(getLogDir(), "mellon.log");
}

export function getLogMaxBytes(): number {
  return envNumber("MELLON_LOG_MAX_BYTES", DEFAULT_MAX_BYTES);
}

export function getLogKeepFiles(): number {
  return Math.floor(envNumber("MELLON_LOG_KEEP_FILES", DEFAULT_KEEP_FILES));
}

function rotateLogs(logFile: string, keep: number): void {
  try {
    const stat = fs.statSync(logFile);
    if (stat.size < getLogMaxBytes()) return;
  } catch {
    return;
  }
  for (let i = keep; i >= 1; i -= 1) {
    const from = i === 1 ? logFile : `${logFile}.${i - 1}`;
    const to = `${logFile}.${i}`;
    try {
      if (fs.existsSync(to)) fs.rmSync(to, { force: true });
      if (fs.existsSync(from)) fs.renameSync(from, to);
    } catch {
      // best-effort rotation
    }
  }
}

function isSecretKey(key: string): boolean {
  return /authorization|cookie|(?:api|access|private)[_-]?key|token|password|secret/i.test(key);
}

function redactLogText(text: string): string {
  let redacted = text
    .replace(/\bBearer\s+[A-Za-z0-9_.~+/=-]+/gi, "Bearer [redacted]")
    .replace(/([?&](?:token|api[_-]?key|password|secret)=)[^&#\s]+/gi, "$1[redacted]")
    .replace(/("(?:api[_-]?key|access[_-]?token|password|secret|authorization|cookie)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[redacted]"');
  for (const [key, value] of Object.entries(process.env)) {
    if (value && value.length >= 8 && isSecretKey(key)) {
      redacted = redacted.replaceAll(value, "[redacted]");
    }
  }
  return redacted;
}

export function appendLog(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const timestamp = new Date().toISOString();
  let metaText = "";
  if (meta && Object.keys(meta).length > 0) {
    try {
      metaText = ` ${JSON.stringify(meta, (key, value) => isSecretKey(key) ? "[redacted]" : value)}`;
    } catch {
      metaText = "";
    }
  }
  const entry: RingEntry = { timestamp, level, scope, message: redactLogText(`${message}${metaText}`).slice(0, 4000).replace(/[\r\n]/g, " ") };
  ring.push(entry);
  if (ring.length > RING_CAPACITY) ring.splice(0, ring.length - RING_CAPACITY);

  const line = `${timestamp} [${level.toUpperCase()}] [${scope}] ${entry.message}\n`;
  try {
    const dir = getLogDir();
    fs.mkdirSync(dir, { recursive: true });
    const logFile = getLogFilePath();
    rotateLogs(logFile, getLogKeepFiles());
    fs.appendFileSync(logFile, line, { encoding: "utf8", mode: 0o600 });
  } catch {
    // logging must never break the app
  }
}

export function logInfo(scope: string, message: string, meta?: Record<string, unknown>): void {
  appendLog("info", scope, message, meta);
}

export function logWarn(scope: string, message: string, meta?: Record<string, unknown>): void {
  appendLog("warn", scope, message, meta);
}

export interface LogFileInfo {
  name: string;
  bytes: number;
  modifiedAt: string;
}

export function listLogFiles(): LogFileInfo[] {
  try {
    return fs
      .readdirSync(getLogDir())
      .filter((name) => name === "mellon.log" || /^mellon\.log\.\d+$/.test(name))
      .map((name) => {
        const full = path.join(getLogDir(), name);
        const stat = fs.statSync(full);
        return { name, bytes: stat.size, modifiedAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export function readRecentLogs(lines = 200): string[] {
  const maxLines = Math.max(1, Math.min(2000, Math.floor(lines)));
  const chunks: string[] = [];
  const logFile = getLogFilePath();
  const candidates = [`${logFile}.1`, logFile];
  for (const file of candidates) {
    try {
      chunks.push(fs.readFileSync(file, "utf8"));
    } catch {
      // missing rotation or log file
    }
  }
  if (chunks.length === 0) {
    return ring.map(
      (e) => `${e.timestamp} [${e.level.toUpperCase()}] [${e.scope}] ${e.message}`,
    );
  }
  const all = chunks.join("").split("\n").filter(Boolean);
  return all.slice(-maxLines).map(redactLogText);
}
