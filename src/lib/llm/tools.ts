import type { AcpSessionMode } from "@/lib/acp/protocol";
import { getHttpToolDefinitions } from "./tools/definitions";
import { handleFilesystemTool } from "./tools/filesystem";
import { handleNotesTool } from "./tools/notes";
import { handleWebTool } from "./tools/web";
import type { HttpToolResult } from "./tools/types";

export { getHttpToolDefinitions };

const WRITE_TOOL_NAMES = new Set(["write", "edit", "bash"]);

export async function executeHttpTool(
  name: string,
  args: Record<string, unknown>,
  options: { cwd?: string; sessionMode?: AcpSessionMode; signal?: AbortSignal },
): Promise<HttpToolResult> {
  const mode = options.sessionMode ?? "plan";
  if (mode === "plan" && WRITE_TOOL_NAMES.has(name)) {
    return {
      kind: name === "bash" ? "shell" : "file",
      title: `Blocked in plan mode: ${name}`,
      detail: "Switch to default or accept-edits mode to allow writes/shell",
      output: `Tool "${name}" is disabled in plan mode (read-only). Ask the user to switch to default or accept-edits mode.`,
      isError: true,
    };
  }

  const ctx = {
    name,
    args,
    cwd: options.cwd,
    sessionMode: mode,
    signal: options.signal,
  };

  const result =
    (await handleFilesystemTool(ctx)) ??
    (await handleWebTool(ctx)) ??
    (await handleNotesTool(ctx)) ??
    null;

  return (
    result ?? {
      kind: "tool",
      title: name,
      detail: "Unknown tool",
      output: `Unknown tool: ${name}`,
      isError: true,
    }
  );
}
