import { NextResponse } from "next/server";
import { loadKnowledgeGraphFromStore } from "@/lib/knowledge-graph-store";
import { computeCalibrationStats } from "@/lib/learner-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const graph = await loadKnowledgeGraphFromStore();
    const calibration = computeCalibrationStats(graph);
    return NextResponse.json({
      calibration,
      totalConcepts: graph.nodes.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute calibration stats." },
      { status: 500 },
    );
  }
}
