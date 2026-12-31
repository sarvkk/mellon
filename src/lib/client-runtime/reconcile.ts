import {
  ACP_AGENTS,
  normalizeAcpAgentId,
  type AcpAgentId,
  type HarnessTurn,
  type ThinkingStep,
  type ToolCallChip,
  type UsageSnapshot,
} from "@/lib/acp/protocol";
import type { WorkspaceSnapshotPayload } from "@/lib/wire";
import type {
  RuntimeDraft,
  RuntimeSession,
  RuntimeWorkspaceSnapshot,
  TurnStreamFrame,
} from "./types";

export interface TurnEventResult {
  turn: HarnessTurn;
  done?: boolean;
  errorMessage?: string;
}

// Updates keep the position of the first event, including during journal replay.
function nextOrder(turn: HarnessTurn) {
  return turn.thinkingSteps.length + turn.toolCalls.length + Number(!!turn.taskPlan);
}

/** Pure reducer for a single server turn event. */
export function reduceTurnEvent(
  turn: HarnessTurn,
  eventName: string,
  data: unknown,
  agentForTurn: AcpAgentId,
): TurnEventResult {
  switch (eventName) {
    case "wire":
      return { turn: { ...turn, rawWireEvents: [...turn.rawWireEvents, data as HarnessTurn["rawWireEvents"][number]] } };
    case "thinking": {
      const incoming = data as ThinkingStep;
      const idx = turn.thinkingSteps.findIndex((s) => s.id === incoming.id);
      if (idx >= 0) {
        const thinkingSteps = turn.thinkingSteps.slice();
        const prior = thinkingSteps[idx];
        thinkingSteps[idx] = {
          ...prior,
          label: (prior.label + incoming.label).slice(-8000),
          detail: incoming.detail ?? prior.detail,
          status: incoming.status ?? prior.status,
        };
        return { turn: { ...turn, thinkingSteps } };
      }
      return { turn: { ...turn, thinkingSteps: [...turn.thinkingSteps, { ...incoming, activityOrder: nextOrder(turn) }] } };
    }
    case "tool": {
      const incoming = data as ToolCallChip;
      const idx = turn.toolCalls.findIndex((c) => c.id === incoming.id);
      if (idx >= 0) {
        const toolCalls = turn.toolCalls.slice();
        toolCalls[idx] = {
          ...toolCalls[idx],
          ...incoming,
          activityOrder: toolCalls[idx].activityOrder,
          subtitle: incoming.subtitle ?? toolCalls[idx].subtitle,
        };
        return { turn: { ...turn, toolCalls } };
      }
      return { turn: { ...turn, toolCalls: [...turn.toolCalls, { ...incoming, activityOrder: nextOrder(turn) }] } };
    }
    case "context":
      return {
        turn: {
          ...turn,
          contextChunks: ((data as { chunks?: HarnessTurn["contextChunks"] })?.chunks ?? []),
        },
      };
    case "plan": {
      const plan = data as HarnessTurn["taskPlan"];
      return { turn: { ...turn, taskPlan: plan && {
        ...plan, activityOrder: turn.taskPlan?.activityOrder ?? nextOrder(turn),
      } } };
    }
    case "delta":
      return {
        turn: {
          ...turn,
          firstTextMs: turn.firstTextMs ?? (data as {firstTextMs?:number})?.firstTextMs,
          answerMarkdown: turn.answerMarkdown + ((data as { text?: string })?.text || ""),
        },
      };
    case "code":
      return { turn: { ...turn, codeSnippet: data as HarnessTurn["codeSnippet"] } };
    case "meta":
      return {
        turn: {
          ...turn,
          sources: (data as { sources?: HarnessTurn["sources"] })?.sources || [],
          followUps: (data as { followUps?: string[] })?.followUps || [],
        },
      };
    case "usage":
      return { turn: { ...turn, usage: data as UsageSnapshot } };
    case "checkpoint":
      return { turn: { ...turn, checkpoint: data as HarnessTurn["checkpoint"] } };
    case "error": {
      const error = data as { message?: string; interrupted?: boolean } | undefined;
      const message = error?.message || "Agent execution error";
      const answer = turn.answerMarkdown;
      return {
        turn: {
          ...turn,
          isStreaming: false,
          incomplete: true,
          error: message,
          thinkingSteps: turn.thinkingSteps.map((s) =>
            s.status === "running" ? { ...s, status: "done" } : s,
          ),
          answerMarkdown:
            error?.interrupted ? `${answer ? `${answer}\n\n` : ""}> ${message}`
              : answer || `Could not run ${ACP_AGENTS[agentForTurn]?.shortLabel ?? agentForTurn}: ${message}`,
        },
        errorMessage: message,
      };
    }
    case "done":
      return {
        turn: {
          ...turn,
          incomplete: turn.incomplete || (data as {cancelled?: boolean})?.cancelled,
          isStreaming: false,
          thinkingSteps: turn.thinkingSteps.map((s) =>
            s.status === "running" ? { ...s, status: "done" } : s,
          ),
          toolCalls: turn.toolCalls.map((c) =>
            c.status === "running" ? { ...c, status: "done" } : c,
          ),
        },
        done: true,
      };
    default:
      return { turn };
  }
}

export function resetTurnForReplay(turn: HarnessTurn): HarnessTurn {
  return {
    ...turn,
    isStreaming: true,
    incomplete: undefined,
    error: undefined,
    streamEndSeq: undefined,
    firstTextMs: undefined,
    answerMarkdown: "",
    thinkingSteps: [],
    toolCalls: [],
    sources: [],
    followUps: [],
    contextChunks: [],
    rawWireEvents: [],
    taskPlan: undefined,
    codeSnippet: undefined,
    usage: undefined,
    checkpoint: undefined,
  };
}

export function trimTurnForPersistence(turn: HarnessTurn): HarnessTurn {
  return {
    ...turn,
    elapsedSeconds: Math.round(turn.elapsedSeconds * 10) / 10,
    attachments: turn.attachments?.map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      size: a.size,
      data: "",
    })),
    rawWireEvents: [],
  };
}

export function normalizeWorkspaceSnapshot(
  ws: WorkspaceSnapshotPayload,
): RuntimeWorkspaceSnapshot {
  const sessions: RuntimeSession[] = Array.isArray(ws.sessions)
    ? (ws.sessions as Array<Record<string, unknown>>).map((s) => ({
        ...(s as unknown as RuntimeSession),
        id: String(s.id),
        title: typeof s.title === "string" && s.title ? s.title : "New track",
        agentId: normalizeAcpAgentId(s.agentId),
        updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : "Just now",
      }))
    : [];

  const turnsByTrack: Record<string, HarnessTurn[]> = {};
  if (ws.turnsByTrack && typeof ws.turnsByTrack === "object") {
    for (const [trackId, list] of Object.entries(ws.turnsByTrack)) {
      if (!Array.isArray(list)) continue;
      turnsByTrack[trackId] = (list as Array<Record<string, unknown>>).map((t) => ({
        ...(t as unknown as HarnessTurn),
        agentId: normalizeAcpAgentId(t?.agentId),
      }));
    }
  }

  const draftsByTrack: Record<string, string> = {};
  if (ws.draftsByTrack && typeof ws.draftsByTrack === "object") {
    for (const [trackId, text] of Object.entries(ws.draftsByTrack)) {
      if (
        typeof text === "string" &&
        text.length > 0 &&
        sessions.some((s) => s.id === trackId)
      ) {
        draftsByTrack[trackId] = text;
      }
    }
  }
  const activeSessionId =
    typeof ws.activeSessionId === "string" &&
    sessions.some((s) => s.id === ws.activeSessionId)
      ? ws.activeSessionId
      : "";

  const drafts: RuntimeDraft[] = Array.isArray(ws.drafts)
    ? (ws.drafts as Array<Record<string, unknown>>)
        .filter((d) => d && typeof d.text === "string" && d.text.trim())
        .map((d) => ({
          ...(d as unknown as RuntimeDraft),
          id: typeof d.id === "string" && d.id ? d.id : String(d.id ?? ""),
          text: d.text as string,
          agentId: normalizeAcpAgentId(d.agentId),
          updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "Just now",
        }))
    : [];

  return {
    sessions,
    turnsByTrack,
    drafts,
    draftsByTrack,
    composerDraft: typeof ws.composerDraft === "string" ? ws.composerDraft : "",
    activeSessionId,
    selectedModels: (ws.selectedModels ?? {}) as Partial<Record<AcpAgentId, string>>,
    selectedEfforts: (ws.selectedEfforts ?? {}) as Partial<Record<AcpAgentId, string>>,
    showCalibration: ws.showCalibration !== false,
  };
}

export function hasWorkspaceContent(ws: Partial<RuntimeWorkspaceSnapshot>): boolean {
  return (
    (ws.sessions?.length ?? 0) > 0 ||
    Object.values(ws.turnsByTrack ?? {}).some((list) => Array.isArray(list) && list.length > 0) ||
    Object.keys(ws.draftsByTrack ?? {}).length > 0 ||
    (ws.drafts?.length ?? 0) > 0 ||
    typeof ws.composerDraft === "string" && ws.composerDraft.length > 0
  );
}

export function parseSseFrames(
  chunk: string,
  buffer: string,
): { frames: TurnStreamFrame[]; rest: string } {
  const merged = buffer + chunk;
  const parts = merged.split("\n\n");
  const rest = parts.pop() || "";
  const frames: TurnStreamFrame[] = [];
  for (const frame of parts) {
    const eventMatch = frame.match(/^event:\s*(.+)$/m);
    const dataMatch = frame.match(/^data:\s*(.+)$/m);
    const idMatch = frame.match(/^id:\s*(\d+)$/m);
    if (!eventMatch || !dataMatch) continue;
    let data: unknown;
    try {
      data = JSON.parse(dataMatch[1]);
    } catch {
      continue;
    }
    frames.push({
      seq: idMatch ? Number(idMatch[1]) : undefined,
      event: eventMatch[1].trim(),
      data,
    });
  }
  return { frames, rest };
}
