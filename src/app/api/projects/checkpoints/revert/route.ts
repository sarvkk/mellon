import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { revertToCheckpoint } from "@/lib/checkpoints";
import { parseJsonBody } from "@/lib/wire-server";
import { checkpointRevertRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, checkpointRevertRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { projectPath, checkpointId } = parsed.data;
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  try {
    const result = await revertToCheckpoint(projectPath, checkpointId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to revert checkpoint." },
      { status: 500 },
    );
  }
}
