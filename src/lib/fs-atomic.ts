import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const writeQueues = new Map<string, Promise<void>>();

export interface AtomicWriteOptions {
  backup?: boolean;
  mode?: number;
}

export type AtomicWriteContent = string | Uint8Array;

export function writeFileAtomicSync(
  filePath: string,
  content: AtomicWriteContent,
  options: AtomicWriteOptions = {},
): void {
  const { backup = true, mode = 0o600 } = options;
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });

  const temporary = () => path.join(
    dir,
    `.${path.basename(resolved)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`,
  );
  const tmpPath = temporary();
  const backupTemp = backup && fs.existsSync(resolved) ? temporary() : undefined;

  try {
    fs.writeFileSync(tmpPath, content, { mode, flush: true });
    try {
      fs.chmodSync(tmpPath, mode);
    } catch {
      // ignore platform chmod errors
    }
    if (backupTemp) {
      fs.copyFileSync(resolved, backupTemp);
      fs.chmodSync(backupTemp, 0o600);
      fs.renameSync(backupTemp, `${resolved}.bak`);
    }
    fs.renameSync(tmpPath, resolved);
  } finally {
    for (const candidate of [tmpPath, backupTemp]) {
      if (!candidate) continue;
      try {
        fs.rmSync(candidate, { force: true });
      } catch {
        // Keep the original operation's error if cleanup fails.
      }
    }
  }
}

export function writeFileAtomic(
  filePath: string,
  content: AtomicWriteContent,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const resolved = path.resolve(filePath);
  const prev = writeQueues.get(resolved) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => {
    writeFileAtomicSync(resolved, content, options);
  });

  writeQueues.set(resolved, next);
  const cleanup = () => {
    if (writeQueues.get(resolved) === next) writeQueues.delete(resolved);
  };
  void next.then(cleanup, cleanup);
  return next;
}


export function readJsonWithBackupFallback<T>(filePath: string): T | null {
  const resolved = path.resolve(filePath);
  for (const candidate of [resolved, `${resolved}.bak`]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      return JSON.parse(fs.readFileSync(candidate, "utf8")) as T;
    } catch {
      // try next candidate
    }
  }
  return null;
}
