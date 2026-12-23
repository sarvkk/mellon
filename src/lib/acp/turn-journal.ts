import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TurnEvent, TurnSummary } from "./turn-broker";

type JournalHeader = Omit<TurnSummary, "status" | "lastSeq" | "finishedAtMs"> & {
  version: 1;
};

export class TurnJournal {
  private readonly dir: string;

  constructor(home: string) {
    this.dir = path.join(home, "turn-journal");
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  private file(turnId: string): string {
    const key = createHash("sha256").update(turnId).digest("hex");
    return path.join(this.dir, `${key}.ndjson`);
  }

  private write(file: string, flags: "a" | "wx", record: unknown): void {
    const fd = fs.openSync(file, flags, 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(record) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  create(turn: TurnSummary): void {
    const { turnId, trackId, agentId, prompt, model, sessionMode, learningMode, projectId, createdAt } = turn;
    const header: JournalHeader = {
      version: 1, turnId, trackId, agentId, prompt, model, sessionMode, learningMode, projectId, createdAt,
    };
    this.write(this.file(turnId), "wx", header);
  }

  append(turnId: string, event: TurnEvent): void {
    // Permission IDs expire with the provider process. Wire events may contain
    // full request bodies, and are only useful during the live session.
    const record = event.event === "permission" || event.event === "wire"
      ? { seq: event.seq, event: "cursor", data: null }
      : event;
    this.write(this.file(turnId), "a", record);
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
      const saved = this.read(path.join(this.dir, name), true);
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
