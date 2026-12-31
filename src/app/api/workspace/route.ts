import { NextRequest, NextResponse } from "next/server";
import {
  loadTrackTurnsForClient,
  loadWorkspaceForClient,
  patchWorkspaceForClient,
  saveWorkspaceForClient,
  UnsupportedDbSchemaError,
} from "@/lib/workspace-service";
import { parseJsonText, serverError } from "@/lib/wire-server";
import { workspacePatchRequestSchema, workspaceWriteRequestSchema } from "@/lib/wire";
import {
  WorkspaceConflictError,
  type WorkspacePatch,
  type WorkspaceSnapshot,
} from "@/lib/workspace-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WORKSPACE_BYTES = 25 * 1024 * 1024;

export async function GET(req: NextRequest) {
  try {
    const trackId = req.nextUrl.searchParams.get("trackId")?.trim();
    if (trackId) {
      const result = await loadTrackTurnsForClient(trackId);
      return NextResponse.json(result);
    }
    const mode = req.nextUrl.searchParams.get("mode");
    const lazyTurns = mode === "light";
    const result = await loadWorkspaceForClient(lazyTurns ? { lazyTurns: true } : undefined);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError || err instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return serverError(err, "Failed to load workspace.");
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
      typeof workspaceInput.composerDraft !== "string" &&
      typeof workspaceInput.activeSessionId !== "string" &&
      !workspaceInput.selectedModels &&
      !workspaceInput.selectedEfforts &&
      typeof workspaceInput.showCalibration !== "boolean"
    ) {
      return NextResponse.json(
        { error: "Workspace payload must include sessions, drafts, draft text, or metadata." },
        { status: 400 },
      );
    }
    const saved = await saveWorkspaceForClient(workspaceInput);
    return NextResponse.json({ ok: true, ...saved, storage: "sqlite" });
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError || err instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return serverError(err, "Failed to save workspace.");
  }
}

export async function POST(req: NextRequest) {
  return handleWrite(req);
}

export async function PUT(req: NextRequest) {
  return handleWrite(req);
}

export async function PATCH(req: NextRequest) {
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_WORKSPACE_BYTES) {
      return NextResponse.json({ error: "Workspace patch too large." }, { status: 413 });
    }
    const parsed = parseJsonText(rawText, workspacePatchRequestSchema);
    if (!parsed.ok) return parsed.response;
    const patch = parsed.data as WorkspacePatch;
    if (
      !patch.upsertTrack &&
      !patch.deleteTrackId &&
      !patch.upsertTurn &&
      !patch.deleteTurn &&
      !patch.setDraft &&
      !patch.preferences
    ) {
      return NextResponse.json(
        { error: "Workspace patch must specify at least one mutation." },
        { status: 400 },
      );
    }
    const saved = await patchWorkspaceForClient(patch);
    return NextResponse.json({ ok: true, ...saved, storage: "sqlite" });
  } catch (err) {
    if (err instanceof UnsupportedDbSchemaError || err instanceof WorkspaceConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return serverError(err, "Failed to patch workspace.");
  }
}
