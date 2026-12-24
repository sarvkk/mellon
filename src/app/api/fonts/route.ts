import { NextRequest, NextResponse } from "next/server";
import {
  deleteUploadedFont,
  listSystemFontFamilies,
  listUploadedFonts,
  saveUploadedFont,
} from "@/lib/fonts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const includeSystem = req.nextUrl.searchParams.get("system") !== "0";
  const [uploaded, system] = await Promise.all([
    listUploadedFonts(),
    includeSystem ? listSystemFontFamilies() : Promise.resolve([]),
  ]);
  return NextResponse.json({ uploaded, system });
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const family = formData.get("family");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing font file." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await saveUploadedFont({
      originalFileName: file.name,
      family: typeof family === "string" ? family : undefined,
      buffer,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ font: result.font }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload font." },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "Missing font id." }, { status: 400 });
  }
  const removed = await deleteUploadedFont(id);
  if (!removed) {
    return NextResponse.json({ error: "Font not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, id });
}
