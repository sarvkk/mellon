import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAllowedProjectPath } from "@/lib/project-registry";
import {
  listFlightRecords,
  scanFlightCandidates,
  toPublicFlightSession,
} from "@/lib/flight-sim";
import { loadKnowledgeGraphFromStore } from "@/lib/knowledge-graph-store";
import { getNodeRetrievability } from "@/lib/knowledge-graph";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const scanSchema = z.object({
  projectPath: z.string().trim().min(1),
});

export async function POST(req: NextRequest) {
  const parsed = parseJsonText(await req.text(), scanSchema);
  if (!parsed.ok) return parsed.response;

  const { projectPath } = parsed.data;
  if (!isAllowedProjectPath(projectPath)) {
    return NextResponse.json(
      { error: "Project path is not registered in Mellon." },
      { status: 403 },
    );
  }

  try {
    const scan = await scanFlightCandidates(projectPath);
    const graph = await loadKnowledgeGraphFromStore();

    // Rank candidates using Knowledge Graph decay/gaps so decaying modules surface first.
    const scoredCandidates = scan.candidates.map((cand) => {
      const base = cand.relativePath.toLowerCase();
      const matchedNode = graph.nodes.find((n) => {
        const lbl = n.label.toLowerCase();
        return base.includes(lbl) || lbl.includes(cand.relativePath.split("/").pop()?.replace(/\.[^.]+$/, "").toLowerCase() || "__none__");
      });
      if (!matchedNode) return cand;
      const retrPct = Math.round(getNodeRetrievability(matchedNode) * 100);
      const reason =
        matchedNode.mastery === "gap"
          ? `Active gap: ${matchedNode.label}`
          : retrPct < 80
            ? `Decaying (${retrPct}% recall): ${matchedNode.label}`
            : `Tracked: ${matchedNode.label} (${matchedNode.mastery})`;
      return { ...cand, reason };
    });

    scoredCandidates.sort((a, b) => Number(Boolean(b.reason)) - Number(Boolean(a.reason)));

    const recentFlights = listFlightRecords(projectPath)
      .slice(0, 8)
      .map(toPublicFlightSession);

    return NextResponse.json({
      ...scan,
      candidates: scoredCandidates,
      recentFlights,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to scan repository for flights." },
      { status: 500 },
    );
  }
}
