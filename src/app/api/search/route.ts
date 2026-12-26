import { NextRequest, NextResponse } from "next/server";
import { searchEverything } from "@/lib/search";
import { parseJsonBody, parseQuery, type ParseResult } from "@/lib/wire-server";
import { searchQuerySchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return search(await parseJsonBody(req, searchQuerySchema));
}

export async function GET(req: NextRequest) {
  return search(parseQuery(req, searchQuerySchema));
}

async function search(parsed: ParseResult<{q: string; limit?: number}>) {
  if (!parsed.ok) return parsed.response;
  try {
    const results = await searchEverything(parsed.data.q, {
      limit: parsed.data.limit ?? 20,
    });
    return NextResponse.json(
      { query: parsed.data.q, results },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Search failed.",
        query: parsed.data.q,
        results: [],
      },
      { status: 500 },
    );
  }
}
