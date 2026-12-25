import { NextRequest, NextResponse } from "next/server";
import {
  detectInstalledAcpAgents,
  getWarmAcpSessionsForCwd,
} from "@/lib/acp/manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const agents = await detectInstalledAcpAgents({ refresh });
  const cwd = process.env.ACP_DEFAULT_CWD || process.cwd();
  const warmSessions = getWarmAcpSessionsForCwd(cwd);

  return NextResponse.json({
    agents,
    cwd,
    platform: process.platform,
    ...(Object.keys(warmSessions).length > 0 ? { warmSessions } : {}),
  });
}
