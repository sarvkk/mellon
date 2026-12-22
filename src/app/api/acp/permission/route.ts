import { NextRequest, NextResponse } from "next/server";
import { resolveAcpPermissionRequest } from "@/lib/acp/acp-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { requestId?: unknown; optionId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  if (!requestId) {
    return NextResponse.json({ error: "requestId is required." }, { status: 400 });
  }

  const optionId =
    typeof body.optionId === "string" && body.optionId.trim() ? body.optionId.trim() : null;
  const resolved = resolveAcpPermissionRequest(requestId, optionId);
  if (!resolved) {
    return NextResponse.json(
      { error: "Permission request expired or already handled." },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true });
}
