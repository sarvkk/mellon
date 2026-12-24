import { NextResponse } from "next/server";
import { buildUploadedFontsCss } from "@/lib/fonts-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const css = await buildUploadedFontsCss();
  return new NextResponse(css, {
    status: 200,
    headers: {
      "Content-Type": "text/css; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
