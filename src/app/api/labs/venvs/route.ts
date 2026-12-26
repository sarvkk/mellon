import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { discoverProjectPythonVenvs } from "@/lib/python-referee";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const projectPath = req.nextUrl.searchParams.get("projectPath")?.trim() || "";
  if (!projectPath) {
    return NextResponse.json({ venvs: [] });
  }
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  const venvs = discoverProjectPythonVenvs(projectPath).map(({ id, label }) => ({ id, label }));
  return NextResponse.json({ venvs });
}
