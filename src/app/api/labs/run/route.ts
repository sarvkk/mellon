import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runPythonReferee } from "@/lib/python-referee";
import { parseJsonBody } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const runLabSchema = z.object({
  language: z.enum(["python"]),
  learnerCode: z.string().max(32_000),
  harnessCode: z.string().min(1).max(32_000),
  timeoutMs: z.number().int().min(500).max(10_000).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = await parseJsonBody(req, runLabSchema);
  if (!parsed.ok) return parsed.response;

  const result = await runPythonReferee({
    learnerCode: parsed.data.learnerCode,
    harnessCode: parsed.data.harnessCode,
    timeoutMs: parsed.data.timeoutMs,
  });

  return NextResponse.json(result);
}
