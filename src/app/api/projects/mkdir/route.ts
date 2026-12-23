import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/wire-server";
import { projectMkdirRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed;
}

export async function POST(req: NextRequest) {
  try {
    const parsed = await parseJsonBody(req, projectMkdirRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const parent = path.resolve(
      expandHome(typeof body.parentPath === "string" ? body.parentPath : "~"),
    );
    const rawName = typeof body.name === "string" ? body.name.trim() : "";

    if (!rawName || rawName === "." || rawName === ".." || /[\\/]/.test(rawName)) {
      return NextResponse.json(
        { error: "Enter a valid folder name (no slashes)." },
        { status: 400 },
      );
    }

    if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
      return NextResponse.json(
        { error: `Parent directory not found: ${parent}` },
        { status: 400 },
      );
    }

    const target = path.join(parent, rawName);
    if (fs.existsSync(target)) {
      return NextResponse.json(
        { error: `Folder already exists: ${rawName}` },
        { status: 409 },
      );
    }

    fs.mkdirSync(target, { recursive: false });
    return NextResponse.json({ path: target, name: rawName });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create folder" },
      { status: 400 },
    );
  }
}
