import { NextRequest, NextResponse } from "next/server";
import { detectInstalledAcpAgents } from "@/lib/acp/manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const agents = await detectInstalledAcpAgents({ refresh });
  return NextResponse.json({
    agents,
    cwd: process.env.ACP_DEFAULT_CWD || process.cwd(),
    platform: process.platform,
  });
}
