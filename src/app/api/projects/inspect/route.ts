import { NextRequest, NextResponse } from "next/server";
import { inspectProjectDirectory } from "@/lib/projects-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { path?: string };
    const rawPath = typeof body.path === "string" ? body.path : "";
    const project = inspectProjectDirectory(rawPath);
    return NextResponse.json({ project });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect project directory" },
      { status: 400 },
    );
  }
}
