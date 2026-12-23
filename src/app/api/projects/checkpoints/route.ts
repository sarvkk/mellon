import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import {
  createWorkspaceCheckpoint,
  isGitRepository,
  listWorkspaceCheckpoints,
} from "@/lib/checkpoints";
import { parseJsonBody, parseQuery } from "@/lib/wire-server";
import {
  checkpointCreateRequestSchema,
  projectCheckpointsQuerySchema,
} from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const parsed = parseQuery(req, projectCheckpointsQuerySchema);
  if (!parsed.ok) return parsed.response;
  const projectPath = parsed.data.path.trim();
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  try {
    const isRepo = await isGitRepository(projectPath);
    if (!isRepo) {
      return NextResponse.json({ isGitRepo: false, checkpoints: [] });
    }
    const limit = Math.min(100, Math.max(1, Number(parsed.data.limit) || 25));
    const checkpoints = await listWorkspaceCheckpoints(projectPath, limit);
    return NextResponse.json({ isGitRepo: true, checkpoints });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list checkpoints." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, checkpointCreateRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { projectPath, trackId, turnId, label } = parsed.data;
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  try {
    const checkpoint = await createWorkspaceCheckpoint(projectPath, {
      trackId,
      turnId,
      label: label || "Manual checkpoint",
    });
    if (!checkpoint) {
      return NextResponse.json(
        { error: "This project is not a Git repository." },
        { status: 400 },
      );
    }
    return NextResponse.json({ checkpoint });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create checkpoint." },
      { status: 500 },
    );
  }
}
