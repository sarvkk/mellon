import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { abortFlightSession, getFlightRecord } from "@/lib/flight-sim";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { mergeConceptsIntoGraph, slugifyConceptId } from "@/lib/knowledge-graph";
import {
  gradeConceptInStore,
  loadKnowledgeGraphFromStore,
  saveKnowledgeGraphToStore,
} from "@/lib/knowledge-graph-store";
import { parseJsonText } from "@/lib/wire-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const abortFlightSchema = z.object({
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

  const rawText = await req.text();
  const parsed = rawText.trim()
    ? parseJsonText(rawText, abortFlightSchema)
    : { ok: true as const, data: {} as z.infer<typeof abortFlightSchema> };
  if (!parsed.ok) return parsed.response;

  try {
    const session = await abortFlightSession({
      flightId: id,
      hypothesis: parsed.data.hypothesis,
      confidence: parsed.data.confidence,
    });

    // Record a real gap + confidence for calibration telemetry when forfeited after an attempt.
    let updatedGraph;
    if (existing.attempts > 0 || parsed.data.hypothesis?.trim()) {
      const conceptId = slugifyConceptId(session.conceptLabel);
      const current = await loadKnowledgeGraphFromStore();
      if (!current.nodes.some((n) => n.id === conceptId)) {
        const seeded = mergeConceptsIntoGraph(
          current,
          {
            concepts: [
              {
                label: session.conceptLabel,
                summary: `Forfeited ${session.mode} flight on ${session.targetFile}`,
                mastery: "gap",
              },
            ],
            edges: [],
          },
          {
            trackId: `flight:${id}`,
            turnId: `flight-forfeit-${id}`,
            mode: "crucible",
            projectId: existing.projectId,
          },
        );
        await saveKnowledgeGraphToStore(seeded);
      }
      const graded = await gradeConceptInStore({
        conceptId,
        rating: 1,
        confidence: parsed.data.confidence,
        note: `Forfeited ${session.mode} flight on ${session.targetFile}`,
      });
      updatedGraph = graded.graph;
    }

    return NextResponse.json({ ok: true, session, graph: updatedGraph });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to abort flight." },
      { status: 500 },
    );
  }
}
