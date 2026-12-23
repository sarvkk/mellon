import { NextRequest, NextResponse } from "next/server";
import { resolveAcpPermissionRequest } from "@/lib/acp/acp-runtime";
import { parseJsonBody } from "@/lib/wire-server";
import { permissionResolveRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, permissionResolveRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { requestId, optionId } = parsed.data;
  const normalizedOption =
    typeof optionId === "string" && optionId.trim() ? optionId.trim() : null;
  const resolved = resolveAcpPermissionRequest(requestId, normalizedOption);
  if (!resolved) {
    return NextResponse.json(
      { error: "Permission request expired or already handled." },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true });
}
