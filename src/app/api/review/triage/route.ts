import { serverError } from "@/lib/wire-server";
import { NextRequest, NextResponse } from "next/server";
import { reviewQueue, REVIEW_BATCH_SIZE } from "@/lib/knowledge-graph";
import { loadKnowledgeGraphFromStore } from "@/lib/knowledge-graph-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const maxParam = Number(req.nextUrl.searchParams.get("max"));
    const maxTargets = Number.isFinite(maxParam) && maxParam >= 1 ? Math.min(12, Math.floor(maxParam)) : REVIEW_BATCH_SIZE;
    const graph = await loadKnowledgeGraphFromStore();
    const {triage, scoped} = reviewQueue(graph, req.nextUrl.searchParams.get("projectId") || undefined, undefined, Date.now(), maxTargets);
    return NextResponse.json({
      triage,
      totalConcepts: scoped.nodes.length,
    });
  } catch (err) {
    return serverError(err, "Failed to build review triage.");
  }
}
