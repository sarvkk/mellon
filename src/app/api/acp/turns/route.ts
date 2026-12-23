import { NextRequest, NextResponse } from "next/server";
import { listRecoverableTurns } from "@/lib/workspace-service";
import { parseQuery } from "@/lib/wire-server";
import { turnsQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const parsed = parseQuery(req, turnsQuerySchema);
  if (!parsed.ok) return parsed.response;
  return NextResponse.json({
    turns: await listRecoverableTurns({
      trackId: parsed.data.trackId || undefined,
      activeOnly: parsed.data.active === "1",
    }),
  });
}
