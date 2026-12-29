import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { abortFlightSession } from "@/lib/flight-sim";
import { lookupFlight } from "../../access";
import { slugifyConceptId } from "@/lib/knowledge-graph";
import { seedAndGradeConceptInStore } from "@/lib/knowledge-graph-store";
import { parseJsonText, serverError } from "@/lib/wire-server";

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
  const flight = lookupFlight(id);
  if (!flight.ok) return flight.response;
  const existing = flight.data;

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
      const graded = await seedAndGradeConceptInStore({
        conceptId,
        seed: {
          label: session.conceptLabel,
          summary: `Forfeited ${session.mode} flight on ${session.targetFile}`,
          mastery: "gap",
          trackId: `flight:${id}`,
          turnId: `flight-forfeit-${id}`,
          mode: "crucible",
          projectId: existing.projectId,
        },
        grade: {
          rating: 1,
          confidence: parsed.data.confidence,
          note: `Forfeited ${session.mode} flight on ${session.targetFile}`,
        },
      });
      updatedGraph = graded.graph;
    }

    return NextResponse.json({ ok: true, session, graph: updatedGraph });
  } catch (err) {
    return serverError(err, "Failed to abort flight.");
  }
}
