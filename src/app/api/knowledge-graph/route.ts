import { NextRequest, NextResponse } from "next/server";
import type { KnowledgeGraphData } from "@/lib/knowledge-graph";
import {
  loadKnowledgeGraphFromStore,
  saveKnowledgeGraphToStore,
} from "@/lib/knowledge-graph-store";
import { SCHEMA_VERSIONS, schemaErrorResponseMessage } from "@/lib/store-schema";
import { parseJsonText } from "@/lib/wire-server";
import { knowledgeGraphPostRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_GRAPH_BYTES = 5 * 1024 * 1024;

export async function GET() {
  try {
    const graph = await loadKnowledgeGraphFromStore();
    return NextResponse.json({ graph });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load knowledge graph." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_GRAPH_BYTES) {
      return NextResponse.json({ error: "Knowledge graph payload too large." }, { status: 413 });
    }
    const parsed = parseJsonText(rawText, knowledgeGraphPostRequestSchema);
    if (!parsed.ok) return parsed.response;
    const graph = parsed.data.graph;
    const next = await saveKnowledgeGraphToStore(
      {
        version: SCHEMA_VERSIONS.knowledgeGraph,
        updatedAt: graph.updatedAt || new Date().toISOString(),
        revision: graph.revision,
        nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
        edges: Array.isArray(graph.edges) ? graph.edges : [],
      } as unknown as KnowledgeGraphData,
      { deletedNodeIds: parsed.data.deletedNodeIds },
    );
    return NextResponse.json({ ok: true, graph: next });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save knowledge graph." },
      { status: 500 },
    );
  }
}
