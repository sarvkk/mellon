import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { writeFileAtomic } from "@/lib/fs-atomic";
import {
  SCHEMA_VERSIONS,
  loadVersionedJson,
  schemaErrorResponseMessage,
} from "@/lib/store-schema";
import { ensureStartupMaintenance } from "@/lib/backup";
import { parseJsonText, parseQuery } from "@/lib/wire-server";
import { projectTracksPostRequestSchema, projectTracksQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TRACKS_PAYLOAD_BYTES = 5 * 1024 * 1024;

function tracksFileFor(projectPath: string): string {
  const resolved = path.resolve(projectPath);
  return path.join(resolved, ".mellon", "tracks.json");
}

export async function GET(req: NextRequest) {
  ensureStartupMaintenance();
  const parsedQuery = parseQuery(req, projectTracksQuerySchema);
  if (!parsedQuery.ok) return parsedQuery.response;
  const projectPath = parsedQuery.data.path || "";
  if (!projectPath) {
    return NextResponse.json({ sessions: [], turnsByTrack: {} });
  }
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
  }
  const filePath = tracksFileFor(projectPath);
  try {
    const parsed = await loadVersionedJson<{
      sessions?: unknown[];
      turnsByTrack?: Record<string, unknown[]>;
    }>(filePath, "tracks");
    if (!parsed) {
      return NextResponse.json({ sessions: [], turnsByTrack: {} });
    }
    return NextResponse.json({
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      turnsByTrack:
        parsed.turnsByTrack && typeof parsed.turnsByTrack === "object"
          ? parsed.turnsByTrack
          : {},
    });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load project tracks." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  ensureStartupMaintenance();
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_TRACKS_PAYLOAD_BYTES) {
      return NextResponse.json({ error: "Payload too large (5 MB limit)." }, { status: 413 });
    }
    const parsed = parseJsonText(rawText, projectTracksPostRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const projectPath = typeof body.projectPath === "string" ? body.projectPath.trim() : "";
    if (!projectPath || !fs.existsSync(projectPath) || !fs.statSync(projectPath).isDirectory()) {
      return NextResponse.json({ error: "Valid projectPath is required." }, { status: 400 });
    }
    if (!isAllowedProjectPath(projectPath)) {
      return NextResponse.json({ error: "Project path is not registered." }, { status: 403 });
    }
    const filePath = tracksFileFor(projectPath);
    await writeFileAtomic(
      filePath,
      `${JSON.stringify(
        {
          version: SCHEMA_VERSIONS.tracks,
          updatedAt: new Date().toISOString(),
          sessions: Array.isArray(body.sessions) ? body.sessions : [],
          turnsByTrack:
            body.turnsByTrack && typeof body.turnsByTrack === "object" ? body.turnsByTrack : {},
        },
        null,
        2,
      )}\n`,
      { backup: true },
    );
    return NextResponse.json({ ok: true, filePath });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save project tracks." },
      { status: 500 },
    );
  }
}
