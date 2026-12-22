import type { LearningMode } from "@/lib/acp/protocol";

export type MasteryLevel = "introduced" | "practiced" | "mastered" | "gap";
export type ConceptRelation = "prerequisite" | "relates_to" | "part_of" | "contrasts_with";

export interface ConceptEvidence {
  trackId: string;
  turnId: string;
  mode: LearningMode;
  timestamp: string;
  note?: string;
}

export interface ConceptNode {
  id: string;
  label: string;
  summary: string;
  mastery: MasteryLevel;
  manualOverride?: boolean;
  trackIds: string[];
  projectIds: string[];
  evidence: ConceptEvidence[];
  updatedAt: string;
}

export interface ConceptEdge {
  source: string;
  target: string;
  relation: ConceptRelation;
  trackIds: string[];
  weight: number;
}

export interface KnowledgeGraphData {
  version: 1;
  updatedAt: string;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

export const KNOWLEDGE_GRAPH_STORAGE_KEY = "mellon-knowledge-graph:v1";

export const EMPTY_KNOWLEDGE_GRAPH: KnowledgeGraphData = {
  version: 1,
  updatedAt: "",
  nodes: [],
  edges: [],
};

export const KNOWLEDGE_GRAPH_SYSTEM_INSTRUCTION = [
  "At the very end of substantive tutoring turns, append a single compact hidden metadata block so Mellon can update the learner's study knowledge graph (never mention this block in prose):",
  '<mellon-concepts>{"concepts":[{"label":"Concept Name","summary":"One-line invariant","mastery":"introduced|practiced|mastered|gap"}],"edges":[{"from":"Concept A","to":"Concept B","relation":"prerequisite|relates_to|part_of|contrasts_with"}]}</mellon-concepts>',
  'Rules: include 1–4 key concepts max; use "introduced" when explaining/planning, "practiced" after a teach-back or code exercise, "mastered" ONLY after the learner passes a quiz/transfer check, and "gap" if a misconception or recall failure surfaced. Omit the block on trivial/meta replies.',
].join("\n");

const CONCEPTS_BLOCK_RE = /<mellon-concepts>\s*([\s\S]*?)\s*<\/mellon-concepts>/gi;
const OPEN_CONCEPTS_TAIL_RE = /<mellon-concepts>[\s\S]*$/i;

export function stripConceptsBlock(markdown: string): string {
  return markdown
    .replace(CONCEPTS_BLOCK_RE, "")
    .replace(OPEN_CONCEPTS_TAIL_RE, "")
    .trimEnd();
}

export function slugifyConceptId(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "concept"
  );
}

export interface ExtractedConceptsPayload {
  concepts: Array<{
    label: string;
    summary?: string;
    mastery?: MasteryLevel;
  }>;
  edges: Array<{
    from: string;
    to: string;
    relation?: ConceptRelation;
  }>;
}

export function extractConceptsFromAnswer(markdown: string): {
  cleanMarkdown: string;
  extracted: ExtractedConceptsPayload | null;
} {
  const cleanMarkdown = stripConceptsBlock(markdown);
  const matches = Array.from(markdown.matchAll(CONCEPTS_BLOCK_RE));
  if (matches.length === 0) {
    return { cleanMarkdown, extracted: null };
  }

  const concepts: ExtractedConceptsPayload["concepts"] = [];
  const edges: ExtractedConceptsPayload["edges"] = [];

  for (const match of matches) {
    const rawJson = match[1]?.trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson) as {
        concepts?: unknown;
        edges?: unknown;
      };
      if (Array.isArray(parsed.concepts)) {
        for (const item of parsed.concepts) {
          if (!item || typeof item !== "object") continue;
          const obj = item as Record<string, unknown>;
          const label = typeof obj.label === "string" ? obj.label.trim() : "";
          if (!label || label.length > 80) continue;
          const summary = typeof obj.summary === "string" ? obj.summary.trim().slice(0, 220) : undefined;
          const rawMastery = typeof obj.mastery === "string" ? obj.mastery.toLowerCase() : "";
          const mastery: MasteryLevel | undefined =
            rawMastery === "introduced" ||
            rawMastery === "practiced" ||
            rawMastery === "mastered" ||
            rawMastery === "gap"
              ? rawMastery
              : undefined;
          concepts.push({ label, summary, mastery });
        }
      }
      if (Array.isArray(parsed.edges)) {
        for (const item of parsed.edges) {
          if (!item || typeof item !== "object") continue;
          const obj = item as Record<string, unknown>;
          const from = typeof obj.from === "string" ? obj.from.trim() : "";
          const to = typeof obj.to === "string" ? obj.to.trim() : "";
          if (!from || !to || from.toLowerCase() === to.toLowerCase()) continue;
          const rawRel = typeof obj.relation === "string" ? obj.relation.toLowerCase() : "";
          const relation: ConceptRelation =
            rawRel === "prerequisite" ||
            rawRel === "relates_to" ||
            rawRel === "part_of" ||
            rawRel === "contrasts_with"
              ? rawRel
              : "relates_to";
          edges.push({ from, to, relation });
        }
      }
    } catch {
      // ignore malformed JSON inside tag
    }
  }

  if (concepts.length === 0 && edges.length === 0) {
    return { cleanMarkdown, extracted: null };
  }
  return { cleanMarkdown, extracted: { concepts, edges } };
}

const MASTERY_RANK: Record<MasteryLevel, number> = {
  gap: 0,
  introduced: 1,
  practiced: 2,
  mastered: 3,
};

/**
 * Productive-friction mastery cap: reading an explanation (/explain, /plan)
 * caps automatic mastery at "introduced"; /feynman or /code can reach "practiced";
 * only /quiz can auto-promote to "mastered". Any mode may flag a "gap".
 */
function capMasteryForMode(requested: MasteryLevel | undefined, mode: LearningMode): MasteryLevel {
  if (requested === "gap") return "gap";
  const maxForMode: MasteryLevel =
    mode === "quiz"
      ? "mastered"
      : mode === "feynman" || mode === "code"
        ? "practiced"
        : "introduced";

  const candidate = requested ?? maxForMode;
  return MASTERY_RANK[candidate] <= MASTERY_RANK[maxForMode] ? candidate : maxForMode;
}

export function mergeConceptsIntoGraph(
  graph: KnowledgeGraphData,
  extracted: ExtractedConceptsPayload,
  meta: { trackId: string; turnId: string; mode: LearningMode; projectId?: string },
): KnowledgeGraphData {
  const now = new Date().toISOString();
  const nodeMap = new Map<string, ConceptNode>();
  for (const n of graph.nodes) {
    nodeMap.set(n.id, {
      ...n,
      trackIds: [...n.trackIds],
      projectIds: [...n.projectIds],
      evidence: [...n.evidence],
    });
  }

  const touchedIds: string[] = [];

  for (const c of extracted.concepts.slice(0, 6)) {
    const id = slugifyConceptId(c.label);
    const nextMastery = capMasteryForMode(c.mastery, meta.mode);
    const existing = nodeMap.get(id);
    if (existing) {
      if (!existing.trackIds.includes(meta.trackId)) existing.trackIds.push(meta.trackId);
      if (meta.projectId && !existing.projectIds.includes(meta.projectId)) {
        existing.projectIds.push(meta.projectId);
      }
      if (c.summary && (!existing.summary || c.summary.length > existing.summary.length)) {
        existing.summary = c.summary;
      }
      if (!existing.manualOverride) {
        if (nextMastery === "gap") {
          existing.mastery = "gap";
        } else if (MASTERY_RANK[nextMastery] > MASTERY_RANK[existing.mastery]) {
          existing.mastery = nextMastery;
        }
      }
      if (!existing.evidence.some((e) => e.turnId === meta.turnId)) {
        existing.evidence.push({
          trackId: meta.trackId,
          turnId: meta.turnId,
          mode: meta.mode,
          timestamp: now,
          note: c.summary,
        });
      }
      existing.updatedAt = now;
    } else {
      nodeMap.set(id, {
        id,
        label: c.label,
        summary: c.summary || "",
        mastery: nextMastery,
        trackIds: [meta.trackId],
        projectIds: meta.projectId ? [meta.projectId] : [],
        evidence: [
          {
            trackId: meta.trackId,
            turnId: meta.turnId,
            mode: meta.mode,
            timestamp: now,
            note: c.summary,
          },
        ],
        updatedAt: now,
      });
    }
    touchedIds.push(id);
  }

  const edgeKey = (s: string, t: string) => `${s}-->${t}`;
  const edgeMap = new Map<string, ConceptEdge>();
  for (const e of graph.edges) {
    edgeMap.set(edgeKey(e.source, e.target), { ...e, trackIds: [...e.trackIds] });
  }

  for (const rawEdge of extracted.edges.slice(0, 8)) {
    const source = slugifyConceptId(rawEdge.from);
    const target = slugifyConceptId(rawEdge.to);
    if (source === target) continue;
    if (!nodeMap.has(source)) {
      nodeMap.set(source, {
        id: source,
        label: rawEdge.from,
        summary: "",
        mastery: "introduced",
        trackIds: [meta.trackId],
        projectIds: meta.projectId ? [meta.projectId] : [],
        evidence: [],
        updatedAt: now,
      });
    }
    if (!nodeMap.has(target)) {
      nodeMap.set(target, {
        id: target,
        label: rawEdge.to,
        summary: "",
        mastery: "introduced",
        trackIds: [meta.trackId],
        projectIds: meta.projectId ? [meta.projectId] : [],
        evidence: [],
        updatedAt: now,
      });
    }
    const key = edgeKey(source, target);
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight += 1;
      if (!existing.trackIds.includes(meta.trackId)) existing.trackIds.push(meta.trackId);
    } else {
      edgeMap.set(key, {
        source,
        target,
        relation: rawEdge.relation || "relates_to",
        trackIds: [meta.trackId],
        weight: 1,
      });
    }
  }

  // If multiple concepts appeared in one turn with no explicit edges, link sequentially so the track graph stays connected.
  if (extracted.edges.length === 0 && touchedIds.length >= 2) {
    for (let i = 0; i < touchedIds.length - 1; i++) {
      const source = touchedIds[i];
      const target = touchedIds[i + 1];
      if (source === target) continue;
      const key = edgeKey(source, target);
      if (!edgeMap.has(key)) {
        edgeMap.set(key, {
          source,
          target,
          relation: "relates_to",
          trackIds: [meta.trackId],
          weight: 1,
        });
      }
    }
  }

  return {
    version: 1,
    updatedAt: now,
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
  };
}

export function loadKnowledgeGraph(): KnowledgeGraphData {
  if (typeof window === "undefined") return EMPTY_KNOWLEDGE_GRAPH;
  try {
    const raw = window.localStorage.getItem(KNOWLEDGE_GRAPH_STORAGE_KEY);
    if (!raw) return EMPTY_KNOWLEDGE_GRAPH;
    const parsed = JSON.parse(raw) as Partial<KnowledgeGraphData>;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    };
  } catch {
    return EMPTY_KNOWLEDGE_GRAPH;
  }
}

export function saveKnowledgeGraph(graph: KnowledgeGraphData): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KNOWLEDGE_GRAPH_STORAGE_KEY, JSON.stringify(graph));
  } catch {
    // ignore storage errors
  }
}
