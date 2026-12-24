import { NextRequest, NextResponse } from "next/server";
import {
  detectInstalledAcpAgents,
  getWarmAcpSessionsForCwd,
  probeAcpSessionInfo,
} from "@/lib/acp/manager";
import { loadAcpRegistry } from "@/lib/acp/registry";
import { isHttpAgentId } from "@/lib/llm/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const agents = await detectInstalledAcpAgents({ refresh });
  const cwd = process.env.ACP_DEFAULT_CWD || process.cwd();
  const warmSessions = getWarmAcpSessionsForCwd(cwd);

  // Pre-warm the primary installed stdio ACP agent in the background if it is
  // not already warm so follow-up `/api/acp/models` or first prompt hits warm.
  if (!refresh) {
    const preferred = loadAcpRegistry().defaultAgent;
    const target =
      (preferred &&
        preferred !== "grok" &&
        !isHttpAgentId(preferred) &&
        agents.find((a) => a.id === preferred && a.installed)) ||
      agents.find((a) => a.installed && a.id !== "grok" && !isHttpAgentId(a.id));
    if (target && !warmSessions[target.id]) {
      void probeAcpSessionInfo(target.id, cwd).catch(() => {});
    }
  }

  return NextResponse.json({
    agents,
    cwd,
    platform: process.platform,
    ...(Object.keys(warmSessions).length > 0 ? { warmSessions } : {}),
  });
}
