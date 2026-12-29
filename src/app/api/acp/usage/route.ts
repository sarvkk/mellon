import { NextRequest, NextResponse } from "next/server";
import { collectLocalUsage } from "@/lib/acp/usage-store";
import { parseQuery } from "@/lib/wire-server";
import { usageQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RANGE_DAYS = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
} as const;

export async function GET(req: NextRequest) {
  const parsed = parseQuery(req, usageQuerySchema);
  if (!parsed.ok) return parsed.response;
  const days = RANGE_DAYS[parsed.data.range];
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const payload = await collectLocalUsage(days, { refresh });
  return NextResponse.json(payload);
}
