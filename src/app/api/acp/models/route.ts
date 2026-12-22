import { NextRequest, NextResponse } from "next/server";
import { probeAcpSessionInfo } from "@/lib/acp/manager";
import { ACP_AGENT_IDS, type AcpAgentId, type AcpSessionInfo } from "@/lib/acp/protocol";
import {
  DEFAULT_HTTP_PROVIDERS,
  isHttpAgentId,
  probeHttpProviderModels,
  type HttpProviderConfig,
} from "@/lib/llm/providers";
import { isAllowedProjectPath } from "@/lib/project-registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_AGENTS = new Set<AcpAgentId>(ACP_AGENT_IDS);

function toHttpSessionInfo(
  agentId: "local" | "api",
  models: { value: string; name: string; description?: string }[],
): AcpSessionInfo {
  return {
    sessionId: `http-${agentId}`,
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: models[0]?.value,
        options: models,
      },
    ],
    currentModeId: "plan",
    availableModes: [
      { id: "plan", name: "Plan" },
      { id: "default", name: "Default" },
    ],
  };
}

export async function GET(req: NextRequest) {
  const rawAgent = req.nextUrl.searchParams.get("agentId") as AcpAgentId | null;
  const agentId: AcpAgentId = rawAgent && VALID_AGENTS.has(rawAgent) ? rawAgent : "agy";
  const cwd = req.nextUrl.searchParams.get("cwd") || undefined;
  if (cwd && !isAllowedProjectPath(cwd)) {
    return NextResponse.json({ error: "Project directory is not registered." }, { status: 403 });
  }

  if (isHttpAgentId(agentId)) {
    const result = await probeHttpProviderModels(agentId, DEFAULT_HTTP_PROVIDERS[agentId]);
    return NextResponse.json({
      agentId,
      session: toHttpSessionInfo(agentId, result.models),
      reachable: result.reachable,
      error: result.reachable ? undefined : result.detail,
    });
  }

  try {
    const session = await probeAcpSessionInfo(agentId, cwd);
    return NextResponse.json({ agentId, session });
  } catch (err) {
    return NextResponse.json(
      {
        agentId,
        error: err instanceof Error ? err.message : "Failed to probe ACP session",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  let body: {
    agentId?: AcpAgentId;
    providerConfig?: HttpProviderConfig;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const agentId = body.agentId;
  if (!agentId || !isHttpAgentId(agentId)) {
    return NextResponse.json({ error: "POST /api/acp/models is only for local/api HTTP providers" }, { status: 400 });
  }

  const config = body.providerConfig ?? DEFAULT_HTTP_PROVIDERS[agentId];
  const result = await probeHttpProviderModels(agentId, config);
  return NextResponse.json({
    agentId,
    session: toHttpSessionInfo(agentId, result.models),
    reachable: result.reachable,
    error: result.reachable ? undefined : result.detail,
  });
}
