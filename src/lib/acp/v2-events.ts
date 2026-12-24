import type { LiveToolEvent } from "./provider-hooks";

export type AcpV2ToolKind = "subagent" | "background_shell";

interface ResolvedEvent {
  kind: AcpV2ToolKind;
  status: LiveToolEvent["status"];
  phase: "start" | "update" | "complete" | "failed";
}

const SUBAGENT_EVENTS: Record<string, ResolvedEvent> = {
  subagent_started: { kind: "subagent", status: "running", phase: "start" },
  subagent_spawned: { kind: "subagent", status: "running", phase: "start" },
  subagent_created: { kind: "subagent", status: "running", phase: "start" },
  subagent_update: { kind: "subagent", status: "running", phase: "update" },
  subagent_message: { kind: "subagent", status: "running", phase: "update" },
  subagent_completed: { kind: "subagent", status: "done", phase: "complete" },
  subagent_finished: { kind: "subagent", status: "done", phase: "complete" },
  subagent_failed: { kind: "subagent", status: "error", phase: "failed" },
  subagent_error: { kind: "subagent", status: "error", phase: "failed" },
  subagent_cancelled: { kind: "subagent", status: "error", phase: "failed" },
  subagent_canceled: { kind: "subagent", status: "error", phase: "failed" },
  background_shell_started: { kind: "background_shell", status: "running", phase: "start" },
  background_shell_created: { kind: "background_shell", status: "running", phase: "start" },
  background_shell_output: { kind: "background_shell", status: "running", phase: "update" },
  background_shell_data: { kind: "background_shell", status: "running", phase: "update" },
  background_shell_completed: { kind: "background_shell", status: "done", phase: "complete" },
  background_shell_exited: { kind: "background_shell", status: "done", phase: "complete" },
  background_shell_finished: { kind: "background_shell", status: "done", phase: "complete" },
  background_shell_failed: { kind: "background_shell", status: "error", phase: "failed" },
  background_shell_error: { kind: "background_shell", status: "error", phase: "failed" },
  terminal_created: { kind: "background_shell", status: "running", phase: "start" },
  terminal_started: { kind: "background_shell", status: "running", phase: "start" },
  terminal_output: { kind: "background_shell", status: "running", phase: "update" },
  terminal_exited: { kind: "background_shell", status: "done", phase: "complete" },
  terminal_released: { kind: "background_shell", status: "done", phase: "complete" },
  terminal_failed: { kind: "background_shell", status: "error", phase: "failed" },
};

function normalizeEventName(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[.\-\s:/]+/g, "_");
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function compactDetail(update: Record<string, unknown>, phase: ResolvedEvent["phase"]): string | undefined {
  const direct = firstString(
    phase === "complete" || phase === "failed"
      ? update.summary
      : update.message,
    update.description,
    update.title,
    update.command,
    update.prompt,
    update.text,
    update.output,
    update.result,
    update.error,
    update.lastMessage,
  );
  if (direct) return direct.slice(0, 600);

  for (const key of ["content", "data", "rawInput"] as const) {
    const value = update[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 600);
    if (value && typeof value === "object") {
      try {
        const serialized = JSON.stringify(value);
        if (serialized && serialized !== "{}") return serialized.slice(0, 600);
      } catch {
        // ignore circular values
      }
    }
  }
  return undefined;
}

/**
 * Pure parser for ACP v2 subagent and background-shell notifications.
 * Providers emit these either as snake_case (`subagent_started`) or dotted
 * (`subagent.started`) session/update names. Returns null for any update that
 * is not a v2 tool lifecycle event so callers can fall through to tool calls.
 */
export function parseAcpV2ToolEvent(
  update: Record<string, unknown>,
  fallbackId?: string,
): LiveToolEvent | null {
  const rawName =
    update.sessionUpdate ?? update.type ?? update.event ?? update.updateType ?? update.kind;
  const name = normalizeEventName(rawName);
  const mapping = SUBAGENT_EVENTS[name];
  if (!mapping) return null;

  const subagentId = firstString(
    update.subagentId,
    update.subagent_id,
    update.subagent,
    update.agentId,
    update.agent_id,
    update.threadId,
    update.thread_id,
    update.taskId,
    update.task_id,
  );
  const shellId = firstString(
    update.shellId,
    update.shell_id,
    update.terminalId,
    update.terminal_id,
    update.processId,
    update.process_id,
    update.sessionId,
    update.session_id,
    typeof update.pid === "number" ? `pid-${update.pid}` : undefined,
  );
  const toolCallId = firstString(update.toolCallId, update.tool_call_id, update.id);
  const id =
    mapping.kind === "subagent"
      ? subagentId || toolCallId || fallbackId
      : shellId || toolCallId || fallbackId;
  if (!id) return null;

  const agentName = firstString(
    update.agentName,
    update.agent_name,
    update.name,
    update.subagentType,
    update.subagent_type,
    update.role,
  );
  const command = firstString(update.command, update.cmd, update.shellCommand, update.shell_command);
  const titleForSubagent =
    firstString(update.title, update.description) ||
    (agentName ? `Subagent: ${agentName}` : "Subagent task");
  const titleForShell =
    firstString(update.title, update.description) ||
    (command ? `Shell: ${command}` : "Background shell");

  const detail = compactDetail(update, mapping.phase);
  const statusOverride = firstString(update.status)?.toLowerCase();
  let status: LiveToolEvent["status"] = mapping.status;
  if (mapping.phase === "update" && statusOverride) {
    if (["completed", "complete", "done", "success", "exited"].includes(statusOverride)) status = "done";
    else if (["failed", "error", "cancelled", "canceled", "killed"].includes(statusOverride)) status = "error";
  }

  const title = mapping.kind === "subagent" ? titleForSubagent : titleForShell;
  return {
    id: `${mapping.kind}-${id}`,
    title: title.slice(0, 180),
    kind: mapping.kind,
    status,
    detail,
  };
}

/** Human-readable label for v2 tool kinds (used by UI chips and tests). */
export function acpV2ToolKindLabel(kind: string | undefined): string | null {
  const normalized = normalizeEventName(kind);
  if (normalized === "subagent" || normalized.startsWith("subagent_")) return "Subagent";
  if (
    normalized === "background_shell" ||
    normalized === "background" ||
    normalized.startsWith("background_shell") ||
    normalized === "terminal" ||
    normalized.startsWith("terminal_")
  ) {
    return "Background shell";
  }
  return null;
}
