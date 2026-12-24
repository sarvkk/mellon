import { NextRequest, NextResponse } from "next/server";
import type { AcpSessionMode } from "@/lib/acp/protocol";
import { handleMcpJsonRpc } from "@/lib/mcp-server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { readReleaseInfo } from "@/lib/changelog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_MODES: AcpSessionMode[] = ["plan", "default", "accept-edits"];

function parseMode(raw: string | null): AcpSessionMode {
  return raw && (ALLOWED_MODES as string[]).includes(raw) ? (raw as AcpSessionMode) : "plan";
}

/**
 * MCP passthrough gateway (JSON-RPC 2.0 over HTTP POST).
 * Protected by the same loopback/session-token middleware as every /api route.
 * Optional query params: `cwd` (must be a registered project) and `sessionMode`.
 */
export async function POST(req: NextRequest) {
  const requestedCwd = req.nextUrl.searchParams.get("cwd")?.trim() || undefined;
  if (requestedCwd && !isAllowedProjectPath(requestedCwd)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  // Default to the server working directory (or ACP_DEFAULT_CWD) so MCP clients
  // can call filesystem tools without knowing a registered project path.
  const cwd = requestedCwd ?? process.env.ACP_DEFAULT_CWD?.trim() ?? process.cwd();
  const sessionMode = parseMode(req.nextUrl.searchParams.get("sessionMode"));

  let body: unknown = null;
  let jsonError = false;
  try {
    body = await req.json();
  } catch {
    jsonError = true;
  }
  if (jsonError) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    );
  }

  const serverVersion = readReleaseInfo().version;
  const result = await handleMcpJsonRpc(body, { cwd, sessionMode, serverVersion });
  if (result.body === null) {
    return new NextResponse(null, { status: result.status });
  }
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  return NextResponse.json(
    {
      name: "mellon",
      protocol: "mcp",
      transport: "http-jsonrpc",
      endpoint: "/api/mcp",
      methods: ["initialize", "ping", "tools/list", "tools/call"],
      note: "POST JSON-RPC 2.0 messages. Optional ?cwd=<registered project>&sessionMode=plan|default|accept-edits.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
