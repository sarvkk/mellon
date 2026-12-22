import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { EMPTY_KNOWLEDGE_GRAPH, type KnowledgeGraphData } from "@/lib/knowledge-graph";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GRAPH_DIR = path.join(os.homedir(), ".mellon");
const GRAPH_FILE = path.join(GRAPH_DIR, "knowledge-graph.json");
const MAX_GRAPH_BYTES = 5 * 1024 * 1024;

export async function GET() {
  try {
    if (!fs.existsSync(GRAPH_FILE)) {
      return NextResponse.json({ graph: EMPTY_KNOWLEDGE_GRAPH });
    }
    const parsed = JSON.parse(fs.readFileSync(GRAPH_FILE, "utf8")) as Partial<KnowledgeGraphData>;
    return NextResponse.json({
      graph: {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        edges: Array.isArray(parsed.edges) ? parsed.edges : [],
      },
    });
  } catch {
    return NextResponse.json({ graph: EMPTY_KNOWLEDGE_GRAPH });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_GRAPH_BYTES) {
      return NextResponse.json({ error: "Knowledge graph payload too large." }, { status: 413 });
    }
    const body = JSON.parse(rawText) as { graph?: Partial<KnowledgeGraphData> };
    if (!body.graph || typeof body.graph !== "object") {
      return NextResponse.json({ error: "graph object is required." }, { status: 400 });
    }
    const next: KnowledgeGraphData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      nodes: Array.isArray(body.graph.nodes) ? body.graph.nodes : [],
      edges: Array.isArray(body.graph.edges) ? body.graph.edges : [],
    };
    fs.mkdirSync(GRAPH_DIR, { recursive: true });
    fs.writeFileSync(GRAPH_FILE, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    return NextResponse.json({ ok: true, graph: next });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save knowledge graph." },
      { status: 500 },
    );
  }
}
