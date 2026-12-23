import type { AcpSessionMode } from "@/lib/acp/protocol";

export interface HttpToolResult {
  kind: string;
  title: string;
  detail: string;
  output: string;
  isError?: boolean;
}

export interface HttpToolContext {
  name: string;
  args: Record<string, unknown>;
  cwd?: string;
  sessionMode: AcpSessionMode;
  signal?: AbortSignal;
}
