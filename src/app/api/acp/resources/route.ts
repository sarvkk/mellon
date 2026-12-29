import { serverError } from "@/lib/wire-server";
import { NextResponse } from "next/server";
import { getResourceSnapshot } from "@/lib/acp/resources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getResourceSnapshot(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return serverError(err, "Failed to read resource usage.");
  }
}
