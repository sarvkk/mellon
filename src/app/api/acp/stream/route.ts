import { NextRequest, NextResponse } from "next/server";
import { subscribeTurn, type LiveTurn } from "@/lib/acp/turn-broker";
import { openAcpTurn, TurnStartError } from "@/lib/acp/turn-service";
import { parseJsonBody } from "@/lib/wire-server";
import { streamRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Opens an SSE view over a server-owned turn. Closing the connection only
 * removes this subscriber; the turn keeps running and buffering events.
 */
function createSseResponse(turn: LiveTurn, fromSeq: number): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: () => void = () => undefined;

  const stream = new ReadableStream({
    start(controller) {
      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const send = (event: string, data: unknown, seq: number) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          closed = true;
        }
      };
      const subscription = subscribeTurn(turn.turnId, fromSeq, {
        onEvent: (entry) => send(entry.event, entry.data, entry.seq),
        onEnd: () => close(),
      });
      unsubscribe = subscription.unsubscribe;
    },
    cancel() {
      // Client disconnected (reload, nav, network drop): drop the subscriber but
      // deliberately leave the turn running so it can be resumed by turnId.
      closed = true;
      unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Mellon-Turn-Id": turn.turnId,
    },
  });
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBody(req, streamRequestSchema);
  if (!parsedBody.ok) return parsedBody.response;

  try {
    const { turn, fromSeq } = await openAcpTurn(parsedBody.data);
    return createSseResponse(turn, fromSeq);
  } catch (err) {
    if (err instanceof TurnStartError) {
      return NextResponse.json(
        { error: err.message, ...(err.activeTurnId ? { activeTurnId: err.activeTurnId } : {}) },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start turn." },
      { status: 500 },
    );
  }
}
