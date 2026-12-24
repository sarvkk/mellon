import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkFlightRepair, getFlightRecord } from "@/lib/flight-sim";
import { isAllowedProjectPath } from "@/lib/project-registry";
import {
  mergeConceptsIntoGraph,
  slugifyConceptId,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";
import {
  gradeConceptInStore,
  loadKnowledgeGraphFromStore,
  saveKnowledgeGraphToStore,
} from "@/lib/knowledge-graph-store";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const checkFlightSchema = z.object({
  updatedContent: z.string().max(500_000),
  hypothesis: z.string().max(1000).optional(),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const existing = getFlightRecord(id);
  if (!existing) {
    return NextResponse.json({ error: "Flight session not found." }, { status: 404 });
  }
  if (!isAllowedProjectPath(existing.projectPath)) {
    return NextResponse.json({ error: "Flight project is no longer registered." }, { status: 403 });
  }

  const parsed = parseJsonText(await req.text(), checkFlightSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await checkFlightRepair({
      flightId: id,
      updatedContent: parsed.data.updatedContent,
      hypothesis: parsed.data.hypothesis,
      confidence: parsed.data.confidence,
    });

    let updatedGraph: KnowledgeGraphData | undefined;
    let knockedOutIds: string[] = [];

    // On real test-suite pass, record compiler-verified transfer mastery in SQLite!
    if (result.passed) {
      const conceptId = slugifyConceptId(result.session.conceptLabel);
      const current = await loadKnowledgeGraphFromStore();
      if (!current.nodes.some((n) => n.id === conceptId)) {
        const seeded = mergeConceptsIntoGraph(
          current,
          {
            concepts: [
              {
                label: result.session.conceptLabel,
                summary: `Verified via Flight Simulator (${result.session.mode}) in ${result.session.targetFile}`,
                mastery: "practiced",
              },
            ],
            edges: [],
          },
          {
            trackId: `flight:${id}`,
            turnId: `flight-seed-${id}`,
            mode: "crucible",
            projectId: existing.projectId,
          },
        );
        await saveKnowledgeGraphToStore(seeded);
      }

      const graded = await gradeConceptInStore({
        conceptId,
        rating: 4,
        verifiedTransfer: true,
        confidence: parsed.data.confidence,
        note: `Survived ${result.session.mode} flight on ${result.session.targetFile} (${result.session.attempts} run${result.session.attempts === 1 ? "" : "s"}, real tests passed)`,
      });
      updatedGraph = graded.graph;
      knockedOutIds = graded.knockedOutIds;
    }

    return NextResponse.json({
      ok: true,
      ...result,
      knockedOutIds,
      graph: updatedGraph,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run flight check." },
      { status: 500 },
    );
  }
}
