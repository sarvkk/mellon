import { NextResponse } from "next/server";
import { detectInstalledAcpAgents } from "@/lib/acp/manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const agents = await detectInstalledAcpAgents();
  return NextResponse.json({
    agents,
    cwd: process.env.ACP_DEFAULT_CWD || process.cwd(),
    platform: process.platform,
  });
}
