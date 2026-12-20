import { NextRequest, NextResponse } from "next/server";
import { collectLocalUsage } from "@/lib/acp/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RANGE_DAYS: Record<string, number> = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export async function GET(req: NextRequest) {
  const range = req.nextUrl.searchParams.get("range") || "24h";
  const days = RANGE_DAYS[range] ?? 1;
  const payload = await collectLocalUsage(days);
  return NextResponse.json(payload);
}
