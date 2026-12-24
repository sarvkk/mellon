import { NextRequest, NextResponse } from "next/server";
import { inspectProjectDirectory } from "@/lib/projects-server";
import { registerProjectPath } from "@/lib/project-registry";
import { parseJsonBody } from "@/lib/wire-server";
import { projectInspectRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, projectInspectRequestSchema);
    if (!parsed.ok) return parsed.response;
    const rawPath = typeof parsed.data.path === "string" ? parsed.data.path : "";
    const project = inspectProjectDirectory(rawPath);
    registerProjectPath(project.path);
    return NextResponse.json({ project });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect project directory" },
      { status: 400 },
    );
  }
}
