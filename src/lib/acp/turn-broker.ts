import { track } from "../telemetry";
import crypto from "node:crypto";
import { TurnJournal } from "./turn-journal";
import type { AcpAgentId, AcpSessionMode, LearningMode } from "./protocol";

export interface TurnEvent {
  seq: number;
  event: string;
  data: unknown;
}

export type TurnStatus = "running" | "done" | "error";

export interface TurnMetaInput {
  turnId?: string;
  trackId: string;
  agentId: AcpAgentId;
  prompt: string;
  model?: string;
  sessionMode?: AcpSessionMode;
  learningMode?: LearningMode;
  projectId?: string;
}

export interface LiveTurn {
  turnId: string;
  trackId: string;
  agentId: AcpAgentId;
  prompt: string;
  model?: string;
  sessionMode?: AcpSessionMode;
  learningMode?: LearningMode;
  projectId?: string;
  createdAt: string;
  createdAtMs: number;
  status: TurnStatus;
  cancelled: boolean;
  lastSeq: number;
  events: TurnEvent[];
  bufferedBytes: number;
  finishedAtMs?: number;
  cancel?: () => void;
  subscribers: Set<TurnSubscriber>;
}

export interface TurnSummary {
  turnId: string;
  trackId: string;
  agentId: AcpAgentId;
  prompt: string;
  model?: string;
  sessionMode?: AcpSessionMode;
  learningMode?: LearningMode;
  projectId?: string;
  status: TurnStatus;
  lastSeq: number;
  createdAt: string;
  finishedAtMs?: number;
}

export interface TurnSubscriberHandlers {
  onEvent: (event: TurnEvent) => void;
  onEnd: (status: TurnStatus) => void;
}

interface TurnSubscriber {
  handlers: TurnSubscriberHandlers;
}

const GLOBAL_BROKER_KEY = "__mellon_turn_broker_v1__";
const GLOBAL_JOURNAL_KEY = "__mellon_turn_journal_v1__";
const TURN_RETENTION_MS = 5 * 60_000;
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
const MAX_EVENTS = 6000;

function getTurns(): Map<string, LiveTurn> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_BROKER_KEY]) {
    g[GLOBAL_BROKER_KEY] = new Map<string, LiveTurn>();
  }
  return g[GLOBAL_BROKER_KEY] as Map<string, LiveTurn>;
}

function getJournal(): TurnJournal | undefined {
  return (globalThis as Record<string, unknown>)[GLOBAL_JOURNAL_KEY] as TurnJournal | undefined;
}

export function initializeTurnJournal(home: string): void {
  if (getJournal()) return;
  const journal = new TurnJournal(home);
  const recovered = journal.recover();
  for (const summary of recovered) {
    getTurns().set(summary.turnId, {
      ...summary,
      createdAtMs: Date.parse(summary.createdAt),
      cancelled: false,
      events: [],
      bufferedBytes: 0,
      subscribers: new Set(),
    });
  }
  (globalThis as Record<string, unknown>)[GLOBAL_JOURNAL_KEY] = journal;
}

function estimateBytes(data: unknown): number {
  if (data === null || data === undefined) return 4;
  if (typeof data === "string") return data.length + 2;
  if (typeof data === "object" && !Array.isArray(data)) {
    const text = (data as { text?: unknown }).text;
    if (typeof text === "string" && Object.keys(data).length === 1) {
      return text.length + 16;
    }
  }
  try {
    return JSON.stringify(data)?.length ?? 0;
  } catch {
    return 128;
  }
}

export function pruneExpiredTurns(now = Date.now()): void {
  const turns = getTurns();
  for (const [id, turn] of turns.entries()) {
    if (turn.status === "running") continue;
    if ((turn.finishedAtMs ?? turn.createdAtMs) + TURN_RETENTION_MS < now) {
      turns.delete(id);
    }
  }
}

export function createTurn(input: TurnMetaInput): LiveTurn {
  pruneExpiredTurns();
  const turnId =
    input.turnId?.trim() || `turn-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const existing = getTurns().get(turnId);
  if (existing) return existing;
  const turn: LiveTurn = {
    turnId,
    trackId: input.trackId,
    agentId: input.agentId,
    prompt: input.prompt,
    model: input.model,
    sessionMode: input.sessionMode,
    learningMode: input.learningMode,
    projectId: input.projectId,
    createdAt: new Date().toISOString(),
    createdAtMs: Date.now(),
    status: "running",
    cancelled: false,
    lastSeq: 0,
    events: [],
    bufferedBytes: 0,
    subscribers: new Set(),
  };
  getJournal()?.create(turn);
  getTurns().set(turnId, turn);
  return turn;
}

export function getTurn(turnId: string): LiveTurn | undefined {
  pruneExpiredTurns();
  return getTurns().get(turnId);
}

export function getActiveTurnForTrack(trackId: string): LiveTurn | undefined {
  pruneExpiredTurns();
  for (const turn of getTurns().values()) {
    if (turn.trackId === trackId && turn.status === "running") return turn;
  }
  return undefined;
}

export function listTurns(options?: { trackId?: string; activeOnly?: boolean }): TurnSummary[] {
  pruneExpiredTurns();
  const out: TurnSummary[] = [];
  for (const turn of getTurns().values()) {
    if (options?.trackId && turn.trackId !== options.trackId) continue;
    if (options?.activeOnly && turn.status !== "running") continue;
    out.push({
      turnId: turn.turnId,
      trackId: turn.trackId,
      agentId: turn.agentId,
      prompt: turn.prompt,
      model: turn.model,
      sessionMode: turn.sessionMode,
      learningMode: turn.learningMode,
      projectId: turn.projectId,
      status: turn.status,
      lastSeq: turn.lastSeq,
      createdAt: turn.createdAt,
      finishedAtMs: turn.finishedAtMs,
    });
  }
  out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return out;
}

function trimBufferedEvents(turn: LiveTurn): void {
  while (
    turn.events.length > 0 &&
    (turn.bufferedBytes > MAX_BUFFERED_BYTES || turn.events.length > MAX_EVENTS)
  ) {
    const removed = turn.events.shift();
    if (!removed) break;
    turn.bufferedBytes -= estimateBytes(removed.data);
  }
}

export function appendTurnEvent(turnId: string, event: string, data: unknown): TurnEvent | null {
  const turn = getTurns().get(turnId);
  if (!turn || turn.status !== "running") return null;
  const entry: TurnEvent = { seq: turn.lastSeq + 1, event, data };
  try {
    getJournal()?.append(turnId, entry);
  } catch {
    const message = "Could not save agent output. Check available disk space and storage permissions.";
    for (const { handlers } of turn.subscribers) {
      try {
        handlers.onEvent({ ...entry, event: "error", data: { message, storageFailed: true } });
      } catch {
        // A broken subscriber must not stop cancellation.
      }
    }
    completeTurn(turnId, "error");
    try {
      turn.cancel?.();
    } catch {
      // Cancellation is best effort after a storage failure.
    }
    return null;
  }
  turn.lastSeq = entry.seq;
  turn.events.push(entry);
  turn.bufferedBytes += estimateBytes(data);
  trimBufferedEvents(turn);
  for (const subscriber of turn.subscribers) {
    try {
      subscriber.handlers.onEvent(entry);
    } catch {
      // A broken subscriber must not break the turn or other subscribers.
    }
  }
  return entry;
}

export function completeTurn(turnId: string, status: Exclude<TurnStatus, "running">): boolean {
  const turn = getTurns().get(turnId);
  if (!turn || turn.status !== "running") return false;
  turn.status = status;
  turn.finishedAtMs = Date.now();
  track({agent: turn.agentId, mode: turn.learningMode, status: turn.cancelled ? "cancelled" : status, ms: turn.finishedAtMs - turn.createdAtMs});
  getJournal()?.close(turnId);
  const subscribers = Array.from(turn.subscribers);
  turn.subscribers.clear();
  for (const subscriber of subscribers) {
    try {
      subscriber.handlers.onEnd(status);
    } catch {
      // ignore
    }
  }
  return true;
}

export interface TurnSubscription {
  found: boolean;
  unsubscribe: () => void;
}

function failCorruptReplay(
  turn: LiveTurn,
  floor: number,
  handlers: TurnSubscriberHandlers,
): TurnSubscription {
  const entry: TurnEvent = {
    seq: Math.max(turn.lastSeq, floor) + 1,
    event: "error",
    data: {
      interrupted: true,
      corrupted: true,
      message: "Saved output for this turn is corrupted and could not be replayed. The journal file was left intact.",
    },
  };
  try {
    handlers.onEvent(entry);
  } catch {
    // The terminal error was still recorded; a broken subscriber cannot recover the replay.
  }
  if (turn.status === "running") {
    turn.cancelled = true;
    try {
      turn.cancel?.();
    } catch {
      // Cancellation is best effort when replay cannot be trusted.
    }
    completeTurn(turn.turnId, "error");
  } else {
    turn.status = "error";
    turn.finishedAtMs ??= Date.now();
  }
  queueMicrotask(() => {
    try {
      handlers.onEnd("error");
    } catch {
      // ignore
    }
  });
  return { found: true, unsubscribe: () => undefined };
}

/**
 * Replays buffered events with seq > fromSeq, then streams live events until
 * the turn finishes. Safe to call after completion (replays and ends).
 */
export function subscribeTurn(
  turnId: string,
  fromSeq: number,
  handlers: TurnSubscriberHandlers,
): TurnSubscription {
  const turn = getTurns().get(turnId);
  if (!turn) return { found: false, unsubscribe: () => undefined };
  const floor = Number.isFinite(fromSeq) ? Math.max(0, Math.floor(fromSeq)) : 0;
  const journal = getJournal();
  const firstBuffered = turn.events[0]?.seq ?? Infinity;
  let replay = turn.events;
  if (journal && firstBuffered > floor + 1) {
    try {
      replay = [
        ...journal.readEvents(turnId).filter((entry) => entry.seq < firstBuffered),
        ...turn.events,
      ];
    } catch {
      return failCorruptReplay(turn, floor, handlers);
    }
  }
  for (const entry of replay) {
    if (entry.seq <= floor) continue;
    try {
      handlers.onEvent(entry);
    } catch {
      // ignore subscriber errors during replay
    }
  }
  if (turn.status !== "running") {
    const status = turn.status;
    queueMicrotask(() => {
      try {
        handlers.onEnd(status);
      } catch {
        // ignore
      }
    });
    return { found: true, unsubscribe: () => undefined };
  }
  const subscriber: TurnSubscriber = { handlers };
  turn.subscribers.add(subscriber);
  return {
    found: true,
    unsubscribe: () => {
      turn.subscribers.delete(subscriber);
    },
  };
}

export function setTurnCancelHandler(turnId: string, cancel: () => void): void {
  const turn = getTurns().get(turnId);
  if (turn) turn.cancel = cancel;
}

export function cancelTurnForTrack(trackId: string): boolean {
  let cancelled = false;
  for (const turn of getTurns().values()) {
    if (turn.trackId !== trackId || turn.status !== "running") continue;
    turn.cancelled = true;
    try {
      turn.cancel?.();
    } catch {
      // cancel is best-effort
    }
    appendTurnEvent(turn.turnId, "done", { mode: "live", cancelled: true });
    completeTurn(turn.turnId, "done");
    cancelled = true;
  }
  return cancelled;
}

export function resetTurnBrokerForTests(): void {
  getJournal()?.closeAll();
  getTurns().clear();
  delete (globalThis as Record<string, unknown>)[GLOBAL_JOURNAL_KEY];
}
