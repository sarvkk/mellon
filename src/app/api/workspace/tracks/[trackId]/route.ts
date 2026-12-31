import { NextRequest, NextResponse } from "next/server";
import {
  loadTrackTurnsForClient,
  UnsupportedDbSchemaError,
} from "@/lib/workspace-service";
import { serverError } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ trackId: string }> },
) {
  try {
    const { trackId } = await context.params;
    const trimmed = trackId?.trim();
    if (!trimmed) {
      return NextResponse.json({ error: "Track ID is required." }, { status: 400 });
    }
    const result = await loadTrackTurnsForClient(trimmed);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return serverError(err, "Failed to load track turns.");
  }
}
