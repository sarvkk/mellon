import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { startFlightSession } from "@/lib/flight-sim";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const startFlightSchema = z.object({
  projectPath: z.string().trim().min(1),
  projectId: z.string().max(128).optional(),
  mode: z.enum(["sabotage", "reconstruct"]).default("sabotage"),
  targetFile: z.string().trim().min(1).max(500),
  targetSymbol: z.string().trim().max(128).optional(),
  testCommand: z.string().trim().max(400).optional(),
  conceptLabel: z.string().trim().max(80).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), startFlightSchema);
  if (!parsed.ok) return parsed.response;

  if (!isAllowedProjectPath(parsed.data.projectPath)) {
    return NextResponse.json(
      { error: "Project path is not registered in Mellon." },
      { status: 403 },
    );
  }

  try {
    const session = await startFlightSession(parsed.data);
    return NextResponse.json({ ok: true, session });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to launch flight simulator." },
      { status: 422 },
    );
  }
}
