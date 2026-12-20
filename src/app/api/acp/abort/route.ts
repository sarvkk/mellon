import { NextRequest, NextResponse } from "next/server";
import { cancelLiveAcpPrompt } from "@/lib/acp/manager";
import type { AcpAgentId } from "@/lib/acp/protocol";
import { isHttpAgentId } from "@/lib/llm/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    agentId?: AcpAgentId;
    trackId?: string;
    cwd?: string;
  };
  const agentId: AcpAgentId = body.agentId || "agy";
  const trackId = body.trackId || "default";
  if (isHttpAgentId(agentId)) {
    return NextResponse.json({ cancelled: true, agentId, trackId });
  }
  const cancelled = cancelLiveAcpPrompt(agentId, trackId, body.cwd);
  return NextResponse.json({ cancelled, agentId, trackId });
}
