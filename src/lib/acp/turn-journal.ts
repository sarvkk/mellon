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

  private read(file: string, repairTail = false): { header: JournalHeader; events: TurnEvent[] } | null {
    const bytes = fs.readFileSync(file);
    const end = bytes.lastIndexOf(10) + 1;
    if (end === 0) {
      // An uncommitted header has never been used to start a provider.
      if (repairTail) fs.unlinkSync(file);
      return null;
    }
    if (repairTail && end < bytes.length) fs.truncateSync(file, end);
    const [first, ...rest] = bytes.toString("utf8", 0, end - 1).split("\n");
    const header = JSON.parse(first) as JournalHeader;
    if (header.version !== 1 || this.file(header.turnId) !== file) {
      throw new Error(`Cannot read turn journal ${path.basename(file)}.`);
    }
    return { header, events: rest.map((line) => JSON.parse(line) as TurnEvent) };
  }

  readEvents(turnId: string): TurnEvent[] {
    return this.read(this.file(turnId))?.events.filter((event) => event.event !== "cursor") ?? [];
  }

  recover(): TurnSummary[] {
    const turns: TurnSummary[] = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!/^[a-f0-9]{64}\.ndjson$/.test(name)) continue;
      let saved: { header: JournalHeader; events: TurnEvent[] } | null = null;
      try {
        saved = this.read(path.join(this.dir, name), true);
      } catch {
        // Skip corrupt journal files so one bad file cannot block turn recovery.
        continue;
      }
      if (!saved) continue;
      const { header: { version: _version, ...header }, events } = saved;
      let last = events.at(-1);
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
