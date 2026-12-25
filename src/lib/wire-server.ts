import { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

export function serverError(err: unknown, fallback: string) {
  return NextResponse.json({ error: err instanceof Error ? err.message : fallback }, { status: 500 });
}

function invalidPayloadResponse(issues: unknown): NextResponse {
  return NextResponse.json(
    { error: "Invalid request payload.", details: issues },
    { status: 400 },
  );
}

export function parseJsonText<T>(rawText: string, schema: ZodType<T>): ParseResult<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }),
    };
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, response: invalidPayloadResponse(result.error.issues) };
  }
  return { ok: true, data: result.data };
}

export async function parseJsonBody<T>(
  req: NextRequest,
  schema: ZodType<T>,
): Promise<ParseResult<T>> {
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Could not read request body." }, { status: 400 }),
    };
  }
  return parseJsonText(rawText, schema);
}

export function parseQuery<T>(
  req: NextRequest,
  schema: ZodType<T>,
): ParseResult<T> {
  const raw: Record<string, string> = {};
  for (const [key, value] of req.nextUrl.searchParams.entries()) {
    raw[key] = value;
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return { ok: false, response: invalidPayloadResponse(result.error.issues) };
  }
  return { ok: true, data: result.data };
}
