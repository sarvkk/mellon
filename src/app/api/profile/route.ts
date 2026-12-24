import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_LEARNER_PROFILE, type LearnerProfile } from "@/lib/learner-profile";
import { writeFileAtomic } from "@/lib/fs-atomic";
import {
  SCHEMA_VERSIONS,
  loadVersionedJson,
  schemaErrorResponseMessage,
} from "@/lib/store-schema";
import { ensureStartupMaintenance, getMellonHome } from "@/lib/backup";
import { parseJsonBody } from "@/lib/wire-server";
import { profilePostRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function profileFile(): string {
  return path.join(getMellonHome(), "profile.json");
}

export async function GET() {
  ensureStartupMaintenance();
  try {
    const raw = await loadVersionedJson<Partial<LearnerProfile>>(profileFile(), "profile");
    if (!raw) {
      return NextResponse.json({ profile: null });
    }
    const rawProfile = { ...(raw as Partial<LearnerProfile> & { version?: number }) };
    delete rawProfile.version;
    const profile = rawProfile;
    return NextResponse.json({
      profile: {
        ...DEFAULT_LEARNER_PROFILE,
        ...profile,
      },
    });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json({ profile: null });
  }
}

export async function POST(req: NextRequest) {
  ensureStartupMaintenance();
  try {
    const parsed = await parseJsonBody(req, profilePostRequestSchema);
    if (!parsed.ok) return parsed.response;
    const merged: LearnerProfile = {
      ...DEFAULT_LEARNER_PROFILE,
      ...(parsed.data.profile as Partial<LearnerProfile>),
      updatedAt: new Date().toISOString(),
    };
    await writeFileAtomic(
      profileFile(),
      `${JSON.stringify({ ...merged, version: SCHEMA_VERSIONS.profile }, null, 2)}\n`,
      { backup: true },
    );
    return NextResponse.json({ ok: true, profile: merged });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save learner profile." },
      { status: 500 },
    );
  }
}
