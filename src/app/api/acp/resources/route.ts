import { NextResponse } from "next/server";
import { getResourceSnapshot } from "@/lib/acp/resources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(getResourceSnapshot(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read resource usage." },
      { status: 500 },
    );
  }
}
