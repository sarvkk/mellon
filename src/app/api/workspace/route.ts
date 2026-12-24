import { NextRequest, NextResponse } from "next/server";
import {
  loadWorkspaceForClient,
  saveWorkspaceForClient,
  UnsupportedDbSchemaError,
} from "@/lib/workspace-service";
import { parseJsonText } from "@/lib/wire-server";
import { workspaceWriteRequestSchema } from "@/lib/wire";
import { WorkspaceConflictError, type WorkspaceSnapshot } from "@/lib/workspace-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WORKSPACE_BYTES = 25 * 1024 * 1024;

export async function GET() {
  try {
    const result = await loadWorkspaceForClient();
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError || err instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load workspace." },
      { status: 500 },
    );
  }
}

async function handleWrite(req: NextRequest) {
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_WORKSPACE_BYTES) {
      return NextResponse.json({ error: "Workspace payload too large." }, { status: 413 });
    }
    const parsed = parseJsonText(rawText, workspaceWriteRequestSchema);
    if (!parsed.ok) return parsed.response;
    const payload = parsed.data;
    const record = "workspace" in payload ? payload.workspace : payload;
    const workspaceInput = record as Partial<WorkspaceSnapshot>;
    if (
      !Array.isArray(workspaceInput.sessions) &&
      !workspaceInput.draftsByTrack &&
      !Array.isArray(workspaceInput.drafts) &&
      typeof workspaceInput.composerDraft !== "string"
    ) {
      return NextResponse.json(
        { error: "Workspace payload must include sessions, drafts, or draft text." },
        { status: 400 },
      );
    }
    const saved = await saveWorkspaceForClient(workspaceInput);
    return NextResponse.json({ ok: true, ...saved, storage: "sqlite" });
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError || err instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save workspace." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  return handleWrite(req);
}

export async function PUT(req: NextRequest) {
  return handleWrite(req);
}
