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

function readRange(fd: number, start: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const read = fs.readSync(fd, buf, filled, length - filled, start + filled);
    if (read === 0) break;
    filled += read;
  }
  return filled === length ? buf : buf.subarray(0, filled);
}

export class TurnJournal {
  private readonly dir: string;
  private readonly pathCache = new Map<string, string>();
  private readonly openHandles = new Map<string, OpenJournalHandle>();

  constructor(home: string) {
    this.dir = path.join(home, "turn-journal");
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
      let offset = 0;
      let headerChunkSize = HEADER_INITIAL_CHUNK_BYTES;
      const headerChunks: Buffer[] = [];
      let headerEnd = -1;
      while (offset < size) {
        const chunk = readRange(fd, offset, Math.min(headerChunkSize, size - offset));
        if (chunk.length === 0) break;
        const nl = chunk.indexOf(0x0a);
        if (nl !== -1) {
          headerChunks.push(chunk.subarray(0, nl));
          headerEnd = offset + nl + 1;
          break;
        }
        headerChunks.push(chunk);
        offset += chunk.length;
        headerChunkSize = Math.min(headerChunkSize * 2, MAX_SCAN_CHUNK_BYTES);
      }

      if (headerEnd === -1) {
        // Scanning to EOF found zero 0x0a bytes: uncommitted header.
        unlinkUncommitted = true;
        return null;
      }

      const firstNewline = headerEnd - 1;
      const header = JSON.parse(Buffer.concat(headerChunks).toString("utf8")) as JournalHeader;
      if (header.version !== 1 || this.file(header.turnId) !== file) {
        throw new Error(`Cannot read turn journal ${path.basename(file)}.`);
      }

      if (size === headerEnd) {
        return { header, last: undefined };
      }

      // Scan backward from EOF (starting at 64KB, clamped at headerEnd) for lastNewline.
      // Never unlink based on a single chunk missing 0x0a.
      let cursor = size;
      let tailChunkSize = TAIL_INITIAL_CHUNK_BYTES;
      let lastNewline = -1;
      let lastChunk: Buffer | null = null;
      let lastChunkStart = 0;
      while (cursor > headerEnd) {
        const start = Math.max(headerEnd, cursor - tailChunkSize);
        const chunk = readRange(fd, start, cursor - start);
        if (chunk.length === 0) {
          cursor = start;
          continue;
        }
        const nl = chunk.lastIndexOf(0x0a);
        if (nl !== -1) {
          lastNewline = start + nl;
          lastChunk = chunk;
          lastChunkStart = start;
          break;
        }
        cursor = start;
        tailChunkSize = Math.min(tailChunkSize * 2, MAX_SCAN_CHUNK_BYTES);
      }

      if (lastNewline === -1) {
        lastNewline = firstNewline;
      }

      if (repairTail && lastNewline + 1 < size) {
        fs.ftruncateSync(fd, lastNewline + 1);
      }

      if (lastNewline + 1 === headerEnd) {
        return { header, last: undefined };
      }

      // Scan backward from lastNewline to the preceding 0x0a (clamped at headerEnd).
      const tailParts: Buffer[] = [];
      let prevCursor = lastNewline;
      if (lastChunk !== null) {
        const localLast = lastNewline - lastChunkStart;
        if (localLast > 0) {
          const prevLocal = lastChunk.lastIndexOf(0x0a, localLast - 1);
          if (prevLocal !== -1) {
            const lineBuf = lastChunk.subarray(prevLocal + 1, localLast);
            return { header, last: JSON.parse(lineBuf.toString("utf8")) as TurnEvent };
          }
          tailParts.push(lastChunk.subarray(0, localLast));
        }
        prevCursor = lastChunkStart;
      }

      let prevChunkSize = TAIL_INITIAL_CHUNK_BYTES;
      while (prevCursor > headerEnd) {
        const start = Math.max(headerEnd, prevCursor - prevChunkSize);
        const chunk = readRange(fd, start, prevCursor - start);
        if (chunk.length === 0) break;
        const prevLocal = chunk.lastIndexOf(0x0a);
        if (prevLocal !== -1) {
          tailParts.push(chunk.subarray(prevLocal + 1));
          break;
        }
        tailParts.push(chunk);
        prevCursor = start;
        prevChunkSize = Math.min(prevChunkSize * 2, MAX_SCAN_CHUNK_BYTES);
      }

      tailParts.reverse();
      return { header, last: JSON.parse(Buffer.concat(tailParts).toString("utf8")) as TurnEvent };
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
