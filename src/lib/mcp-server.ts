import type { AcpSessionMode } from "@/lib/acp/protocol";
import { getHttpToolDefinitions } from "@/lib/llm/tools/definitions";
import { executeHttpTool } from "@/lib/llm/tools";
import type { HttpToolResult } from "@/lib/llm/tools/types";

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export type McpToolExecutor = (
  name: string,
  args: Record<string, unknown>,
  options: { cwd?: string; sessionMode?: AcpSessionMode },
) => Promise<HttpToolResult>;

export interface McpRequestContext {
  cwd?: string;
  sessionMode?: AcpSessionMode;
  serverVersion?: string;
  executeTool?: McpToolExecutor;
}

export interface McpHttpResult {
  status: number;
  /** `null` for notifications (HTTP 202, empty body). */
  body: Record<string, unknown> | null;
}

interface JsonRpcErrorShape {
  code: number;
  message: string;
}

function resultResponse(id: unknown, result: unknown): McpHttpResult {
  return { status: 200, body: { jsonrpc: "2.0", id, result } };
}

function errorResponse(id: unknown, error: JsonRpcErrorShape, status = 200): McpHttpResult {
  return { status, body: { jsonrpc: "2.0", id: id ?? null, error } };
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** Exposes Mellon's local HTTP tools in MCP `tools/list` shape. */
export function listMcpTools(sessionMode: AcpSessionMode = "plan"): McpToolDescriptor[] {
  return getHttpToolDefinitions(sessionMode).map((definition) => ({
    name: definition.function.name,
    description: definition.function.description,
    inputSchema: definition.function.parameters as unknown as Record<string, unknown>,
  }));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: McpRequestContext,
): Promise<HttpToolResult> {
  const sessionMode = ctx.sessionMode ?? "plan";
  if (ctx.executeTool) {
    return ctx.executeTool(name, args, { cwd: ctx.cwd, sessionMode });
  }
  return executeHttpTool(name, args, { cwd: ctx.cwd, sessionMode });
}

/**
 * Pure JSON-RPC 2.0 handler for the MCP passthrough gateway.
 * Supports initialize, ping, tools/list, tools/call, and notification
 * acknowledgement (HTTP 202 with no body). Never throws.
 */
export async function handleMcpJsonRpc(
  body: unknown,
  ctx: McpRequestContext = {},
): Promise<McpHttpResult> {
  const message = asRecord(body);
  if (!message) {
    return errorResponse(null, { code: -32600, message: "Invalid Request" }, 400);
  }
  if (message.jsonrpc !== "2.0") {
    return errorResponse(
      message.id,
      { code: -32600, message: "Invalid Request: jsonrpc must be \"2.0\"" },
      400,
    );
  }
  const method = message.method;
  if (typeof method !== "string" || !method.trim()) {
    return errorResponse(message.id, { code: -32600, message: "Invalid Request: missing method" }, 400);
  }

  const hasId = Object.prototype.hasOwnProperty.call(message, "id") && message.id !== undefined;
  const isNotification = !hasId;

  if (isNotification) {
    // Notifications (e.g. notifications/initialized) have no response body.
    return { status: 202, body: null };
  }
  if (method.startsWith("notifications/")) {
    return { status: 202, body: null };
  }

  const id = message.id;
  const params = asRecord(message.params) ?? {};
  const sessionMode = ctx.sessionMode ?? "plan";

  try {
    switch (method) {
      case "initialize": {
        const requested =
          typeof params.protocolVersion === "string" && params.protocolVersion.trim()
            ? params.protocolVersion.trim()
            : MCP_PROTOCOL_VERSION;
        return resultResponse(id, {
          protocolVersion: requested,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "mellon", version: ctx.serverVersion ?? "0.1.0" },
        });
      }
      case "ping":
        return resultResponse(id, {});
      case "tools/list":
        return resultResponse(id, { tools: listMcpTools(sessionMode) });
      case "tools/call": {
        const name = typeof params.name === "string" ? params.name.trim() : "";
        if (!name) {
          return errorResponse(id, { code: -32602, message: "Invalid params: tool name is required" });
        }
        const args = asRecord(params.arguments) ?? {};
        const result = await runTool(name, args, ctx);
        return resultResponse(id, {
          content: [{ type: "text", text: result.output || result.title }],
          isError: result.isError === true,
        });
      }
      default:
        return errorResponse(id, { code: -32601, message: `Method not found: ${method}` });
    }
  } catch (err) {
    return errorResponse(id, {
      code: -32603,
      message: err instanceof Error ? err.message : "Internal error",
    });
  }
}
