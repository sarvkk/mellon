import { NextRequest, NextResponse } from "next/server";
import { nextReview, reviewQueue, type FsrsRating } from "@/lib/knowledge-graph";
import { gradeConceptInStore } from "@/lib/knowledge-graph-store";
import { parseJsonText, serverError } from "@/lib/wire-server";
import { reviewGradeRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), reviewGradeRequestSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { conceptId, rating, note, confidence, projectId, usedHint } = parsed.data;
    const result = await gradeConceptInStore({
      conceptId, projectId,
      rating: rating as FsrsRating,
      note,
      confidence: confidence as 1 | 2 | 3 | 4 | undefined,
      usedHint,
    });
    if (!result.updatedNode) {
      return NextResponse.json({ error: `Concept "${conceptId}" not found.` }, { status: 404 });
    }
    const queue = reviewQueue(result.graph, projectId);
    return NextResponse.json({
      ok: true,
      node: result.updatedNode,
      knockedOutIds: result.knockedOutIds,
      propagatedIds: result.propagatedIds,
      triage: queue.triage,
      nextReview: nextReview(queue),
      graph: result.graph,
    });
  } catch (err) {
    return serverError(err, "Failed to grade concept.");
  }
}
