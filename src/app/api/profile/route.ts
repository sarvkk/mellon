import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_LEARNER_PROFILE, type LearnerProfile } from "@/lib/learner-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROFILE_DIR = path.join(os.homedir(), ".mellon");
const PROFILE_FILE = path.join(PROFILE_DIR, "profile.json");

export async function GET() {
  try {
    if (!fs.existsSync(PROFILE_FILE)) {
      return NextResponse.json({ profile: null });
    }
    const raw = JSON.parse(fs.readFileSync(PROFILE_FILE, "utf8")) as Partial<LearnerProfile>;
    return NextResponse.json({
      profile: {
        ...DEFAULT_LEARNER_PROFILE,
        ...raw,
      },
    });
  } catch {
    return NextResponse.json({ profile: null });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { profile?: Partial<LearnerProfile> };
    if (!body.profile || typeof body.profile !== "object") {
      return NextResponse.json({ error: "profile object is required." }, { status: 400 });
    }
    const merged: LearnerProfile = {
      ...DEFAULT_LEARNER_PROFILE,
      ...body.profile,
      updatedAt: new Date().toISOString(),
    };
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    fs.writeFileSync(PROFILE_FILE, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
    return NextResponse.json({ ok: true, profile: merged });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save learner profile." },
      { status: 500 },
    );
  }
}
