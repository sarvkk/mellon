import { NextRequest, NextResponse } from "next/server";
import { getGraphTriagePlan, type FsrsRating } from "@/lib/knowledge-graph";
import { gradeConceptInStore } from "@/lib/knowledge-graph-store";
import { parseJsonText } from "@/lib/wire-server";
import { reviewGradeRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), reviewGradeRequestSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { conceptId, rating, note, confidence } = parsed.data;
    const result = await gradeConceptInStore({
      conceptId,
      rating: rating as FsrsRating,
      note,
      confidence: confidence as 1 | 2 | 3 | 4 | undefined,
    });
    if (!result.updatedNode) {
      return NextResponse.json({ error: `Concept "${conceptId}" not found.` }, { status: 404 });
    }
    const triage = getGraphTriagePlan(result.graph);
    return NextResponse.json({
      ok: true,
      node: result.updatedNode,
      knockedOutIds: result.knockedOutIds,
      propagatedIds: result.propagatedIds,
      triage,
      graph: result.graph,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to grade concept." },
      { status: 500 },
    );
  }
}
