import { NextRequest, NextResponse } from "next/server";
import { getGraphTriagePlan } from "@/lib/knowledge-graph";
import { loadKnowledgeGraphFromStore } from "@/lib/knowledge-graph-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const maxParam = Number(req.nextUrl.searchParams.get("max"));
    const maxTargets = Number.isFinite(maxParam) && maxParam >= 1 ? Math.min(12, Math.floor(maxParam)) : 5;
    const graph = await loadKnowledgeGraphFromStore();
    const triage = getGraphTriagePlan(graph, { maxTargets });
    return NextResponse.json({
      triage,
      totalConcepts: graph.nodes.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to build review triage." },
      { status: 500 },
    );
  }
}
