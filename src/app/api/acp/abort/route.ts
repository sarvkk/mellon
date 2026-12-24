import { NextRequest, NextResponse } from "next/server";
import { cancelAcpTurn } from "@/lib/acp/turn-service";
import { getWorkerLanes } from "@/lib/acp/worker-lanes";
import type { AcpAgentId } from "@/lib/acp/protocol";
import { parseJsonBody } from "@/lib/wire-server";
import { abortRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, abortRequestSchema);
  if (!parsed.ok) return parsed.response;
  const agentId: AcpAgentId = parsed.data.agentId || "agy";
  const trackId = parsed.data.trackId?.trim() || "default";
  // Cancellation always runs on the immediate control path, never queued
  // behind a hung provider turn.
  return getWorkerLanes().control(() => {
    const cancelled = cancelAcpTurn(agentId, trackId, parsed.data.cwd);
    return NextResponse.json({ cancelled, agentId, trackId });
  });
}
