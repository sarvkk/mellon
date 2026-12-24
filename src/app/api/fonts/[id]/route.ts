import { NextRequest, NextResponse } from "next/server";
import { readUploadedFontBinary } from "@/lib/fonts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const resolved = await readUploadedFontBinary(id);
  if (!resolved) {
    return NextResponse.json({ error: "Font not found." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(resolved.buffer), {
    status: 200,
    headers: {
      "Content-Type": resolved.font.mimeType,
      "Content-Length": String(resolved.buffer.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
