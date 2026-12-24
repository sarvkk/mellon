import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createQuickCapture,
  deleteQuickCapture,
  listQuickCaptures,
  updateQuickCaptureStatus,
  type QuickCaptureStatus,
} from "@/lib/quick-captures-store";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const capturePostSchema = z.object({
  text: z.string().trim().min(1).max(8000),
  sourceTitle: z.string().max(200).optional(),
  sourceUrl: z.string().max(1000).optional(),
  projectId: z.string().max(128).optional(),
});

const capturePatchSchema = z.object({
  id: z.string().trim().min(1).max(128),
  status: z.enum(["inbox", "promoted", "archived"]),
});

export async function GET(req: NextRequest) {
  try {
    const rawStatus = req.nextUrl.searchParams.get("status");
    const status: QuickCaptureStatus | "all" =
      rawStatus === "inbox" || rawStatus === "promoted" || rawStatus === "archived" || rawStatus === "all"
        ? rawStatus
        : "inbox";
    const captures = await listQuickCaptures(status, 50);
    return NextResponse.json({ captures });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list quick captures." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), capturePostSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const capture = await createQuickCapture(parsed.data);
    return NextResponse.json({ ok: true, capture });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save capture." },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), capturePatchSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const updated = await updateQuickCaptureStatus(parsed.data.id, parsed.data.status);
    if (!updated) {
      return NextResponse.json({ error: "Capture not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update capture." },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing capture id." }, { status: 400 });
  }
  try {
    const removed = await deleteQuickCapture(id);
    if (!removed) {
      return NextResponse.json({ error: "Capture not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete capture." },
      { status: 500 },
    );
  }
}
