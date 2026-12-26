import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { discoverProjectPythonVenvs, runPythonReferee } from "@/lib/python-referee";
import { parseJsonBody } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const runLabSchema = z.object({
  language: z.enum(["python"]),
  learnerCode: z.string().max(32_000),
  harnessCode: z.string().min(1).max(32_000),
  timeoutMs: z.number().int().min(500).max(10_000).optional(),
  projectPath: z.string().min(1).max(1000).optional(),
  venvId: z.string().min(1).max(64).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, runLabSchema);
  if (!parsed.ok) return parsed.response;

  let pythonBin: string | undefined;
  if (parsed.data.venvId) {
    if (!parsed.data.projectPath || !isAllowedProjectPath(parsed.data.projectPath)) {
      return NextResponse.json(
        { error: "Selected project is not registered." },
        { status: 403 },
      );
    }
    const venvs = discoverProjectPythonVenvs(parsed.data.projectPath);
    const match = venvs.find((v) => v.id === parsed.data.venvId);
    if (!match) {
      return NextResponse.json(
        { error: `Virtualenv "${parsed.data.venvId}" was not found in the active project.` },
        { status: 404 },
      );
    }
    pythonBin = match.pythonBin;
  }

  const result = await runPythonReferee({
    learnerCode: parsed.data.learnerCode,
    harnessCode: parsed.data.harnessCode,
    timeoutMs: parsed.data.timeoutMs,
    pythonBin,
  });

  return NextResponse.json(result);
}
