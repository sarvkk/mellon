import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TurnEvent, TurnSummary } from "./turn-broker";

type JournalHeader = Omit<TurnSummary, "status" | "lastSeq" | "finishedAtMs"> & {
  version: 1;
};

interface OpenJournalHandle {
  fd: number;
  lastSyncMs: number;
}

const PERIODIC_FSYNC_MS = 2000;
const HEADER_INITIAL_CHUNK_BYTES = 4 * 1024;
const TAIL_INITIAL_CHUNK_BYTES = 64 * 1024;
const MAX_SCAN_CHUNK_BYTES = 1024 * 1024;

export type ReadSync = (
  fd: number,
  buffer: Buffer,
  offset: number,
  length: number,
  position: number,
) => number;

export interface TurnJournalOptions {
  readSync?: ReadSync;
}

function defaultReadSync(
  fd: number,
  buffer: Buffer,
  offset: number,
  length: number,
  position: number,
): number {
  return fs.readSync(fd, buffer, offset, length, position);
}

function readRange(readSync: ReadSync, fd: number, start: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const read = readSync(fd, buf, filled, length - filled, start + filled);
    if (read <= 0) {
      throw new Error(`Unexpected end of journal while reading bytes ${start}..${start + length}.`);
    }
    filled += read;
  }
  return buf;
}

function scanHeader(
  readSync: ReadSync,
  fd: number,
  size: number,
): { end: number; line: Buffer } | null {
  const parts: Buffer[] = [];
  let offset = 0;
  let chunkSize = HEADER_INITIAL_CHUNK_BYTES;
  while (offset < size) {
    const chunk = readRange(readSync, fd, offset, Math.min(chunkSize, size - offset));
    const newline = chunk.indexOf(0x0a);
    if (newline !== -1) {
      parts.push(chunk.subarray(0, newline));
      return { end: offset + newline + 1, line: Buffer.concat(parts) };
    }
    parts.push(chunk);
    offset += chunk.length;
    chunkSize = Math.min(chunkSize * 2, MAX_SCAN_CHUNK_BYTES);
  }
  return null;
}

function scanLastLine(
  readSync: ReadSync,
  fd: number,
  minOffset: number,
  size: number,
): { end: number; line: Buffer } | null {
  let cursor = size;
  let chunkSize = TAIL_INITIAL_CHUNK_BYTES;
  let committedEnd = -1;
  const parts: Buffer[] = [];
  while (cursor > minOffset) {
    const start = Math.max(minOffset, cursor - chunkSize);
    const chunk = readRange(readSync, fd, start, cursor - start);
    let end = chunk.length;
    if (committedEnd === -1) {
      const newline = chunk.lastIndexOf(0x0a);
      if (newline === -1) {
        // Bytes after the last committed newline are an incomplete tail.
        cursor = start;
        chunkSize = Math.min(chunkSize * 2, MAX_SCAN_CHUNK_BYTES);
        continue;
      }
      committedEnd = start + newline + 1;
      end = newline;
    }
    const previous = end > 0 ? chunk.lastIndexOf(0x0a, end - 1) : -1;
    if (previous !== -1) {
      parts.push(chunk.subarray(previous + 1, end));
      break;
    }
    parts.push(chunk.subarray(0, end));
    cursor = start;
    chunkSize = Math.min(chunkSize * 2, MAX_SCAN_CHUNK_BYTES);
  }
  if (committedEnd === -1) return null;
  parts.reverse();
  return { end: committedEnd, line: Buffer.concat(parts) };
}

export class TurnJournal {
  private readonly dir: string;
  private readonly readSync: ReadSync;
  private readonly pathCache = new Map<string, string>();
  private readonly openHandles = new Map<string, OpenJournalHandle>();

  constructor(home: string, options: TurnJournalOptions = {}) {
    this.dir = path.join(home, "turn-journal");
    this.readSync = options.readSync ?? defaultReadSync;
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  private file(turnId: string): string {
    let cached = this.pathCache.get(turnId);
    if (!cached) {
      const key = createHash("sha256").update(turnId).digest("hex");
      cached = path.join(this.dir, `${key}.ndjson`);
      if (this.pathCache.size >= 512) this.pathCache.clear();
      this.pathCache.set(turnId, cached);
    }
    return cached;
  }

  private ensureHandle(turnId: string): OpenJournalHandle {
    const existing = this.openHandles.get(turnId);
    if (existing) return existing;
    const fd = fs.openSync(this.file(turnId), "a", 0o600);
    const handle: OpenJournalHandle = { fd, lastSyncMs: Date.now() };
    this.openHandles.set(turnId, handle);
    return handle;
  }

  create(turn: TurnSummary): void {
    const { turnId, trackId, agentId, prompt, model, sessionMode, learningMode, projectId, createdAt } = turn;
    const header: JournalHeader = {
      version: 1, turnId, trackId, agentId, prompt, model, sessionMode, learningMode, projectId, createdAt,
    };
    const filePath = this.file(turnId);
    const fd = fs.openSync(filePath, "wx", 0o600);
    try {
      fs.writeSync(fd, JSON.stringify(header) + "\n");
      fs.fsyncSync(fd);
    } catch (err) {
      fs.closeSync(fd);
      throw err;
    }
    this.openHandles.set(turnId, { fd, lastSyncMs: Date.now() });
  }

  append(turnId: string, event: TurnEvent): void {
    // Permission IDs expire with the provider process. Wire events may contain
    // full request bodies, and are only useful during the live session.
    const record = event.event === "permission" || event.event === "wire"
      ? { seq: event.seq, event: "cursor", data: null }
      : event;
    const line = JSON.stringify(record) + "\n";
    const handle = this.ensureHandle(turnId);
    // Synchronous write into the OS kernel page cache survives SIGKILL of the
    // Node process without paying an fsync stall on every single token.
    fs.writeSync(handle.fd, line);
    const now = Date.now();
    const isTerminal = event.event === "done" || event.event === "error";
    if (isTerminal || now - handle.lastSyncMs >= PERIODIC_FSYNC_MS) {
      fs.fsyncSync(handle.fd);
      handle.lastSyncMs = now;
    }
    if (isTerminal) {
      this.close(turnId);
    }
  }

  close(turnId: string): void {
    const handle = this.openHandles.get(turnId);
    if (!handle) return;
    this.openHandles.delete(turnId);
    try {
      fs.closeSync(handle.fd);
    } catch {
      // ignore already-closed fd
    }
  }

  closeAll(): void {
    for (const handle of this.openHandles.values()) {
      try {
        fs.closeSync(handle.fd);
      } catch {
        // ignore
      }
    }
    this.openHandles.clear();
  }

  private read(file: string): { header: JournalHeader; events: TurnEvent[] } | null {
    const bytes = fs.readFileSync(file);
    const end = bytes.lastIndexOf(10) + 1;
    if (end === 0) return null;
    const [first, ...rest] = bytes.toString("utf8", 0, end - 1).split("\n");
    const header = JSON.parse(first) as JournalHeader;
    if (header.version !== 1 || this.file(header.turnId) !== file) {
      throw new Error(`Cannot read turn journal ${path.basename(file)}.`);
    }
    return { header, events: rest.map((line) => JSON.parse(line) as TurnEvent) };
  }

  private readHeadTail(file: string, repairTail = false): { header: JournalHeader; last?: TurnEvent } | null {
    let unlinkUncommitted = false;
    const fd = fs.openSync(file, repairTail ? "r+" : "r");
    try {
      const size = fs.fstatSync(fd).size;
      if (size === 0) {
        unlinkUncommitted = true;
        return null;
      }

      // Scan forward from byte 0 in growing chunks for the first 0x0a (headerEnd).
      const head = scanHeader(this.readSync, fd, size);
      if (!head) {
        // Fully scanned to EOF without a newline: uncommitted header.
        unlinkUncommitted = true;
        return null;
      }

      const header = JSON.parse(head.line.toString("utf8")) as JournalHeader;
      if (header.version !== 1 || this.file(header.turnId) !== file) {
        throw new Error(`Cannot read turn journal ${path.basename(file)}.`);
      }

      if (size === head.end) {
        return { header, last: undefined };
      }

      // Scan backward from EOF for the last complete line; an incomplete tail
      // is truncated to the last committed newline.
      const tail = scanLastLine(this.readSync, fd, head.end, size);
      const committedEnd = tail?.end ?? head.end;
      if (repairTail && committedEnd < size) {
        fs.ftruncateSync(fd, committedEnd);
      }
      if (!tail) {
        return { header, last: undefined };
      }

      return { header, last: JSON.parse(tail.line.toString("utf8")) as TurnEvent };
    } finally {
      fs.closeSync(fd);
      if (unlinkUncommitted && repairTail) {
        fs.unlinkSync(file);
      }
    }
  }

  readEvents(turnId: string): TurnEvent[] {
    return this.read(this.file(turnId))?.events.filter((event) => event.event !== "cursor") ?? [];
  }

  recover(): TurnSummary[] {
    const turns: TurnSummary[] = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!/^[a-f0-9]{64}\.ndjson$/.test(name)) continue;
      let saved: { header: JournalHeader; last?: TurnEvent } | null = null;
      try {
        saved = this.readHeadTail(path.join(this.dir, name), true);
      } catch {
        // Skip corrupt journal files so one bad file cannot block turn recovery.
        continue;
      }
      if (!saved) continue;
      const { header: { version: _version, ...header } } = saved;
      let last = saved.last;
      if (last?.event !== "done" && last?.event !== "error") {
        last = {
          seq: (last?.seq ?? 0) + 1,
          event: "error",
          data: {
            interrupted: true,
            message: "The agent turn was interrupted when Mellon restarted. Saved output is available.",
          },
        };
        this.append(header.turnId, last);
      }
      turns.push({
        ...header,
        status: last.event === "done" ? "done" : "error",
        lastSeq: last.seq,
      });
    }
    return turns;
  }
}
