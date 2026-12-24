import { NextRequest, NextResponse } from "next/server";
import { mellonStudyPackSchema } from "@/lib/study-packs";
import {
  deleteStudyPackFromStore,
  listStudyPacksFromStore,
  saveStudyPackToStore,
} from "@/lib/study-packs-store";
import { parseJsonText } from "@/lib/wire-server";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PACK_BYTES = 512 * 1024;
const packPostSchema = z.object({
  pack: mellonStudyPackSchema,
});

export async function GET() {
  try {
    const packs = await listStudyPacksFromStore();
    return NextResponse.json({ packs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list study packs." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_PACK_BYTES) {
      return NextResponse.json({ error: "Study pack payload too large." }, { status: 413 });
    }
    const parsed = parseJsonText(raw, packPostSchema);
    if (!parsed.ok) return parsed.response;
    const saved = await saveStudyPackToStore(parsed.data.pack);
    return NextResponse.json({ ok: true, pack: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save study pack." },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing pack id." }, { status: 400 });
  }
  try {
    const removed = await deleteStudyPackFromStore(id);
    if (!removed) {
      return NextResponse.json({ error: "Custom pack not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete study pack." },
      { status: 500 },
    );
  }
}
