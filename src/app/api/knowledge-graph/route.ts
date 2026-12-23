import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { EMPTY_KNOWLEDGE_GRAPH, type KnowledgeGraphData } from "@/lib/knowledge-graph";
import { writeFileAtomic } from "@/lib/fs-atomic";
import {
  SCHEMA_VERSIONS,
  loadVersionedJson,
  schemaErrorResponseMessage,
} from "@/lib/store-schema";
import { ensureStartupMaintenance, getMellonHome } from "@/lib/backup";
import { parseJsonText } from "@/lib/wire-server";
import { knowledgeGraphPostRequestSchema } from "@/lib/wire";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_GRAPH_BYTES = 5 * 1024 * 1024;

function graphFile(): string {
  return path.join(getMellonHome(), "knowledge-graph.json");
}

export async function GET() {
  ensureStartupMaintenance();
  try {
    const parsed = await loadVersionedJson<Partial<KnowledgeGraphData>>(
      graphFile(),
      "knowledgeGraph",
    );
    if (!parsed) {
      return NextResponse.json({ graph: EMPTY_KNOWLEDGE_GRAPH });
    }
    return NextResponse.json({
      graph: {
        version: SCHEMA_VERSIONS.knowledgeGraph,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        edges: Array.isArray(parsed.edges) ? parsed.edges : [],
      },
    });
  } catch (err) {
    const schemaMessage = schemaErrorResponseMessage(err);
    if (schemaMessage) {
      return NextResponse.json({ error: schemaMessage }, { status: 409 });
    }
    return NextResponse.json({ graph: EMPTY_KNOWLEDGE_GRAPH });
  }
}

export async function POST(req: NextRequest) {
  ensureStartupMaintenance();
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_GRAPH_BYTES) {
      return NextResponse.json({ error: "Knowledge graph payload too large." }, { status: 413 });
    }
    const parsed = parseJsonText(rawText, knowledgeGraphPostRequestSchema);
    if (!parsed.ok) return parsed.response;
    const graph = parsed.data.graph;
    const next = {
      version: SCHEMA_VERSIONS.knowledgeGraph,
      updatedAt: new Date().toISOString(),
      nodes: Array.isArray(graph.nodes) ? graph.nodes : [],
      edges: Array.isArray(graph.edges) ? graph.edges : [],
    } as unknown as KnowledgeGraphData;
    await writeFileAtomic(graphFile(), `${JSON.stringify(next, null, 2)}\n`, { backup: true });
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
