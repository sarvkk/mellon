import fs from "node:fs";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { resolveAllowedLocalImage } from "@/lib/local-media-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rawPath = req.nextUrl.searchParams.get("path") ?? "";
  const resolved = await resolveAllowedLocalImage(rawPath);

  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const ifNoneMatch = req.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === resolved.etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: resolved.etag,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // Stream directly from disk to avoid buffering full image payloads in heap.
  const nodeStream = fs.createReadStream(resolved.realPath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": resolved.mimeType,
      "Content-Length": String(resolved.size),
      ETag: resolved.etag,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
