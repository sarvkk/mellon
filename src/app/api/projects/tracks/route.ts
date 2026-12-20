import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function tracksFileFor(projectPath: string): string {
  const resolved = path.resolve(projectPath);
  return path.join(resolved, ".mellon", "tracks.json");
}

export async function GET(req: NextRequest) {
  const projectPath = req.nextUrl.searchParams.get("path") || "";
  if (!projectPath) {
    return NextResponse.json({ sessions: [], turnsByTrack: {} });
  }
  const filePath = tracksFileFor(projectPath);
  try {
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ sessions: [], turnsByTrack: {} });
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as {
      sessions?: unknown[];
      turnsByTrack?: Record<string, unknown[]>;
    };
    return NextResponse.json({
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      turnsByTrack:
        parsed.turnsByTrack && typeof parsed.turnsByTrack === "object"
          ? parsed.turnsByTrack
          : {},
    });
  } catch {
    return NextResponse.json({ sessions: [], turnsByTrack: {} });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectPath?: string;
      sessions?: unknown[];
      turnsByTrack?: Record<string, unknown[]>;
    };
    const projectPath = typeof body.projectPath === "string" ? body.projectPath.trim() : "";
    if (!projectPath || !fs.existsSync(projectPath) || !fs.statSync(projectPath).isDirectory()) {
      return NextResponse.json({ error: "Valid projectPath is required." }, { status: 400 });
    }
    const filePath = tracksFileFor(projectPath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify(
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          sessions: Array.isArray(body.sessions) ? body.sessions : [],
          turnsByTrack:
            body.turnsByTrack && typeof body.turnsByTrack === "object" ? body.turnsByTrack : {},
        },
        null,
        2,
      ),
      "utf8",
    );
    return NextResponse.json({ ok: true, filePath });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save project tracks." },
      { status: 500 },
    );
  }
}
