import { NextRequest, NextResponse } from "next/server";
import { reviewQueue, type FsrsRating } from "@/lib/knowledge-graph";
import { gradeConceptInStore } from "@/lib/knowledge-graph-store";
import { parseJsonText, serverError } from "@/lib/wire-server";
import { reviewGradeRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), reviewGradeRequestSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const { conceptId, rating, note, confidence, projectId } = parsed.data;
    const result = await gradeConceptInStore({
      conceptId, projectId,
      rating: rating as FsrsRating,
      note,
      confidence: confidence as 1 | 2 | 3 | 4 | undefined,
    });
    if (!result.updatedNode) {
      return NextResponse.json({ error: `Concept "${conceptId}" not found.` }, { status: 404 });
    }
    const {triage, scoped} = reviewQueue(result.graph, projectId);
    return NextResponse.json({
      ok: true,
      node: result.updatedNode,
      knockedOutIds: result.knockedOutIds,
      propagatedIds: result.propagatedIds,
      triage,
      nextReview: triage.targets[0] ? {label:triage.targets[0].label, dueAt:null} :
        scoped.nodes.filter(n => n.fsrs && Number.isFinite(Date.parse(n.fsrs.dueAt)))
          .map(n => ({label:n.label, dueAt:n.fsrs!.dueAt}))
          .sort((a,b) => Date.parse(a.dueAt)-Date.parse(b.dueAt))[0],
      graph: result.graph,
    });
  } catch (err) {
    return serverError(err, "Failed to grade concept.");
  }
}
