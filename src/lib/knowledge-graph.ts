import { assessConcept, MASTERY_RANK, type AssessmentContext } from "./tutor-assessment";
import { CONCEPTS_BLOCK_RE, stripConceptsBlock } from "./answer-markdown";
import type { LearningMode } from "@/lib/acp/protocol";
import {
  DAY_MS,
  FSRS_RATING_OPTIONS,
  applyImplicitRepetition,
  buildFallbackRecallPrompt,
  buildTriagePlan,
  computePrerequisiteWeights,
  createInitialFsrsState,
  getStateRetrievability,
  outcomeToFsrsRating,
  scheduleFsrsReview,
  type ConceptFsrsState,
  type FsrsRating,
  type RecallPromptItem,
  type TriagePlan,
} from "@/lib/fsrs";

export { FSRS_RATING_OPTIONS };
export type { ConceptFsrsState, FsrsRating, RecallPromptItem, TriagePlan };

type ReviewOutcome = "recalled" | "transferred" | "gap";

export type MasteryLevel = "introduced" | "practiced" | "mastered" | "gap";
export type ConceptRelation = "prerequisite" | "relates_to" | "part_of" | "contrasts_with";

export interface ConceptEvidence {
  trackId: string;
  turnId: string;
  mode: LearningMode;
  timestamp: string;
  note?: string;
  outcome?: ReviewOutcome;
  confidence?: 1 | 2 | 3 | 4;
  assisted?: boolean;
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
  /** FSRS v5 scheduling state (migrated lazily from evidence when absent). */
  fsrs?: ConceptFsrsState;
  /** Pre-baked recall prompts for <100ms micro-drills and triage sessions. */
  recallPrompts?: RecallPromptItem[];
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
  revision?: string;
  /** Deleted concept IDs mapped to their ISO deletion timestamp to block stale cross-window resurrections. */
  tombstones?: Record<string, string>;
  /** Deleted canonical edge keys mapped to their ISO deletion timestamp. */
  edgeTombstones?: Record<string, string>;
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
  'For substantive teaching end with one exact tag, no commentary about formatting. Omit it for simple repetition. Include only changed concepts (1–3): <mellon-concepts>{"concepts":[{"label":"Name","summary":"short invariant"}]}</mellon-concepts>.',
  'Only for an actual learner attempt add fields INSIDE the corresponding concepts[] item: "outcome" (practice for assisted/repeated, recalled for independent reasoning, transferred for a new application with reasoning, gap for a specific error) and short "evidence". For transfer only, quote the learner’s words showing the new use in "application". Never grade your own example or assign mastery.',
  'Optional recall "prompt" or top-level "edges":[{"from":"A","to":"B","relation":"prerequisite"}]. Cite inspected files with lines where relevant.',
].join("\n");

const SYMMETRIC_RELATIONS = new Set<ConceptRelation>(["relates_to", "contrasts_with"]);

export function canonicalEdgeKey(
  source: string,
  target: string,
  relation: ConceptRelation,
): string {
  if (SYMMETRIC_RELATIONS.has(relation)) {
    const [a, b] = source <= target ? [source, target] : [target, source];
    return `${a}<->${b}::${relation}`;
  }
  return `${source}-->${target}::${relation}`;
}

function shortStableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function slugifyConceptId(label: string): string {
  const normalized = label.trim().normalize("NFKC").toLowerCase();
  if (!normalized) return "concept";

  const withOperators = normalized
    .replace(/\+\+/g, "-plus-plus")
    .replace(/\+/g, "-plus-")
    .replace(/#/g, "-sharp-");

  const hasNonAsciiWord = Array.from(withOperators).some(
    (ch) => ch.charCodeAt(0) > 0x7f && /\p{L}|\p{N}|\p{M}/u.test(ch),
  );
  let rawSlug: string;
  if (hasNonAsciiWord) {
    rawSlug = withOperators
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
      .replace(/^-+|-+$/g, "");
  } else {
    rawSlug = withOperators
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  let slug: string;
  const codePoints = Array.from(rawSlug);
  if (!rawSlug) {
    slug = `u-${shortStableHash(normalized)}`;
  } else if (codePoints.length > 64) {
    slug = `${codePoints.slice(0, 55).join("").replace(/-+$/g, "")}-${shortStableHash(rawSlug)}`;
  } else {
    slug = rawSlug;
  }
  return canonicalConceptId(slug);
}

// Use only explicit synonyms. Related systems (engine, stack, pipeline) stay distinct.
function canonicalConceptId(id:string) {
  switch (id) {
    case "forward-pass": case "forward-propagation": return "inference-forward-pass";
    case "ai-inference": case "model-inference": return "inference";
    case "key-value-cache": case "kv-caching": return "kv-cache";
    case "autoregressive-decoding": return "autoregressive-generation";
    default: return id;
  }
}

export interface ExtractedConceptsPayload {
  concepts: Array<{
    label: string;
    summary?: string;
    mastery?: MasteryLevel;
    outcome?: ReviewOutcome;
    inherited?: boolean;
    assisted?: boolean;
    application?: string;
    evidence?: string;
    prompt?: string;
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
        outcome?: unknown; evidence?: unknown; application?: unknown;
        concepts?: unknown;
        edges?: unknown;
      };
      if (Array.isArray(parsed.concepts)) {
        for (const item of parsed.concepts) {
          if (!item || typeof item !== "object") continue;
          const fields = item as Record<string, unknown>;
          // Never guess which of several concepts a block-level grade refers to.
          const inherited = parsed.concepts.length === 1 && fields.outcome === undefined && fields.evidence === undefined && typeof parsed.outcome === "string" && typeof parsed.evidence === "string";
          const obj: Record<string, unknown> = inherited ? {...fields,outcome:parsed.outcome,evidence:parsed.evidence,application:parsed.application} : fields;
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
          const outcome = obj.outcome === "recalled" || obj.outcome === "transferred" || obj.outcome === "gap"
            ? obj.outcome : undefined;
          const evidence = typeof obj.evidence === "string" ? obj.evidence.trim().slice(0, 220) : undefined;
          const prompt = typeof obj.prompt === "string" ? obj.prompt.trim().slice(0, 280) : undefined;
          const application = typeof obj.application === "string" ? obj.application.trim().slice(0, 220) : undefined;
          concepts.push({ label, summary, mastery, outcome, evidence, prompt, application, inherited, assisted: obj.outcome === "practice" });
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

function cloneGraphNodeMap(nodes: ConceptNode[], nowMs: number): Map<string, ConceptNode> {
  const nodeMap = new Map<string, ConceptNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, {
      ...n,
      trackIds: [...n.trackIds],
      projectIds: [...n.projectIds],
      evidence: [...n.evidence],
      recallPrompts: n.recallPrompts ? [...n.recallPrompts] : undefined,
      fsrs: ensureNodeFsrs(n, nowMs),
    });
  }
  return nodeMap;
}

/**
 * Lazily computes a valid FSRS state for legacy nodes that predate FSRS
 * by replaying their timestamped evidence outcomes.
 */
export function ensureNodeFsrs(node: ConceptNode, nowMs = Date.now()): ConceptFsrsState {
  if (node.fsrs && Number.isFinite(Date.parse(node.fsrs.dueAt))) {
    return node.fsrs;
  }
  const firstTs = Date.parse(node.evidence[0]?.timestamp ?? node.updatedAt);
  let state = createInitialFsrsState(Number.isFinite(firstTs) ? firstTs : nowMs);
  for (const ev of node.evidence) {
    if (!ev.outcome) continue;
    const ts = Date.parse(ev.timestamp);
    if (!Number.isFinite(ts)) continue;
    state = scheduleFsrsReview(state, outcomeToFsrsRating(ev.outcome), ts);
  }
  return state;
}

export function getNodeRetrievability(node: ConceptNode, nowMs = Date.now()): number {
  return getStateRetrievability(ensureNodeFsrs(node, nowMs), nowMs);
}

export function getNodePrimaryPrompt(node: ConceptNode): RecallPromptItem {
  const existing = node.recallPrompts?.find((p) => p.question.trim().length > 0);
  if (existing) return existing;
  return buildFallbackRecallPrompt(node.id, node.label, node.summary);
}

function appendRecallPrompt(
  existing: RecallPromptItem[] | undefined,
  promptText: string | undefined,
  conceptId: string,
  summary: string | undefined,
  nowIso: string,
): RecallPromptItem[] | undefined {
  const trimmed = promptText?.trim();
  if (!trimmed) return existing;
  const list = existing ? [...existing] : [];
  if (list.some((p) => p.question.toLowerCase() === trimmed.toLowerCase())) {
    return list;
  }
  list.unshift({
    id: `rp-${conceptId}-${Date.now().toString(36)}`,
    question: trimmed,
    expectedInvariant: summary?.trim() || undefined,
    createdAt: nowIso,
    source: "tutor",
  });
  return list.slice(0, 4);
}

function projectEdges(edges: ConceptEdge[], nodes: Map<string, ConceptNode>, projectId: string) {
  return edges.filter(e => nodes.get(e.source)?.projectIds.includes(projectId) && nodes.get(e.target)?.projectIds.includes(projectId));
}

/**
 * Grades a concept explicitly (from Quick Review, Micro-Drill, or Triage),
 * updates its FSRS schedule, and propagates FIRe fractional credit down
 * `prerequisite` edges so advanced recall knocks out prerequisite review debt.
 *
 * Productive-friction invariant: self-rated reviews cap automatic mastery at
 * `practiced` unless `verifiedTransfer` is explicitly true.
 */
export function gradeConceptInGraph(
  graph: KnowledgeGraphData,
  input: {
    conceptId: string;
    rating: FsrsRating;
    verifiedTransfer?: boolean;
    projectId?: string;
    nowMs?: number;
    note?: string;
    confidence?: 1 | 2 | 3 | 4;
    usedHint?: boolean;
    trackId?: string;
    turnId?: string;
    mode?: LearningMode;
  },
): {
  graph: KnowledgeGraphData;
  updatedNode: ConceptNode | null;
  knockedOutIds: string[];
  propagatedIds: string[];
} {
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const target = graph.nodes.find((n) => n.id === input.conceptId);
  if (!target || (input.projectId && !target.projectIds.includes(input.projectId))) {
    return { graph, updatedNode: null, knockedOutIds: [], propagatedIds: [] };
  }

  const nodeMap = cloneGraphNodeMap(graph.nodes, nowMs);

  const assisted = Boolean(input.usedHint);
  // Assisted passes earn practice credit but cap FSRS scheduling at Hard (2)
  // so an unaided recall check comes due sooner.
  const effectiveRating: FsrsRating =
    assisted && input.rating >= 2 ? (2 as FsrsRating) : input.rating;

  const primary = nodeMap.get(input.conceptId)!;
  const nextFsrs = scheduleFsrsReview(primary.fsrs, effectiveRating, nowMs);
  primary.fsrs = nextFsrs;
  primary.updatedAt = nowIso;

  const outcome: ReviewOutcome =
    input.rating === 1
      ? "gap"
      : !assisted && input.rating === 4 && input.verifiedTransfer
        ? "transferred"
        : "recalled";

  if (!primary.manualOverride) {
    if (outcome === "gap") {
      primary.mastery = "gap";
    } else if (outcome === "transferred") {
      primary.mastery = "mastered";
    } else if (
      (!assisted || primary.mastery !== "gap") &&
      MASTERY_RANK.practiced > MASTERY_RANK[primary.mastery]
    ) {
      primary.mastery = "practiced";
    }
  }

  primary.evidence.push({
    trackId: input.trackId ?? primary.trackIds[0] ?? "micro-drill",
    turnId: input.turnId ?? `${input.verifiedTransfer && !assisted ? "transfer" : "review"}-${nowMs}`,
    mode: input.mode ?? "quiz",
    timestamp: nowIso,
    note:
      input.note?.trim() ||
      (outcome === "gap"
        ? "Missed during recall check"
        : assisted
          ? "Passed recall check (with hint)"
          : "Passed recall check"),
    outcome,
    confidence: input.confidence,
    ...(assisted ? { assisted: true } : {}),
  });

  // FIRe propagation along prerequisite edges when the concept was passed.
  const knockedOutIds: string[] = [];
  const propagatedIds: string[] = [];
  if (input.rating >= 2) {
    const rawDecay = input.rating === 4 ? 0.65 : input.rating === 3 ? 0.55 : 0.35;
    const baseDecay = assisted ? rawDecay * 0.5 : rawDecay;
    const edges = input.projectId ? projectEdges(graph.edges, nodeMap, input.projectId) : graph.edges;
    const weights = computePrerequisiteWeights(primary.id, edges, baseDecay, 4);
    for (const [prereqId, weight] of weights.entries()) {
      const prereq = nodeMap.get(prereqId);
      if (!prereq) continue;
      const prevDueMs = Date.parse(prereq.fsrs?.dueAt ?? "");
      const wasDue =
        prereq.mastery === "gap" || (Number.isFinite(prevDueMs) && prevDueMs <= nowMs);
      const { state: nextPrereqFsrs } = applyImplicitRepetition(
        prereq.fsrs,
        weight,
        nowMs,
      );
      prereq.fsrs = nextPrereqFsrs;
      propagatedIds.push(prereqId);
      const nextDueMs = Date.parse(nextPrereqFsrs.dueAt);
      const stillDue =
        prereq.mastery === "gap" || (Number.isFinite(nextDueMs) && nextDueMs <= nowMs);
      if (wasDue && !stillDue) knockedOutIds.push(prereqId);
    }
  }

  return {
    graph: {
      ...graph,
      updatedAt: nowIso,
      nodes: Array.from(nodeMap.values()),
    },
    updatedNode: primary,
    knockedOutIds,
    propagatedIds,
  };
}

export function mergeConceptsIntoGraph(
  graph: KnowledgeGraphData,
  extracted: ExtractedConceptsPayload,
  meta: AssessmentContext & { trackId: string; turnId: string; projectId?: string; nowMs?: number },
): KnowledgeGraphData {
  const nowMs = meta.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const nodeMap = cloneGraphNodeMap(graph.nodes, nowMs);

  const touchedIds: string[] = [];
  const passedOutcomes: Array<{ id: string; rating: FsrsRating }> = [];

  for (const c of extracted.concepts.slice(0, 6)) {
    const id = slugifyConceptId(c.label);
    const existing = nodeMap.get(id);
    const {mastery: nextMastery, outcome, note} = assessConcept(c, meta, existing);
    const evidence: ConceptEvidence = {
      trackId: meta.trackId, turnId: meta.turnId, mode: meta.mode,
      timestamp: now, note: note || c.summary, outcome,
    };
    if (existing) {
      if (existing.evidence.some(e => e.turnId === meta.turnId && e.trackId === meta.trackId)) continue;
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
        } else if ((existing.mastery !== "gap" || outcome) &&
          MASTERY_RANK[nextMastery] > MASTERY_RANK[existing.mastery]) {
          existing.mastery = nextMastery;
        }
      }
      existing.evidence.push(evidence);
      if (outcome) {
        const rating = outcomeToFsrsRating(outcome);
        existing.fsrs = scheduleFsrsReview(existing.fsrs, rating, nowMs);
        if (rating >= 2) passedOutcomes.push({ id, rating });
      }
      existing.recallPrompts = appendRecallPrompt(
        existing.recallPrompts,
        c.prompt,
        id,
        c.summary || existing.summary,
        now,
      );
      existing.updatedAt = now;
    } else {
      let fsrs = createInitialFsrsState(nowMs);
      if (outcome) {
        const rating = outcomeToFsrsRating(outcome);
        fsrs = scheduleFsrsReview(fsrs, rating, nowMs);
        if (rating >= 2) passedOutcomes.push({ id, rating });
      }
      nodeMap.set(id, {
        id,
        label: c.label,
        summary: c.summary || "",
        mastery: nextMastery,
        trackIds: [meta.trackId],
        projectIds: meta.projectId ? [meta.projectId] : [],
        evidence: [evidence],
        updatedAt: now,
        fsrs,
        recallPrompts: appendRecallPrompt(undefined, c.prompt, id, c.summary, now),
      });
    }
    touchedIds.push(id);
  }

  const edgeMap = new Map<string, ConceptEdge>();
  const connectedPairs = new Set<string>();
  const pairKey = (a: string, b: string) => (a <= b ? `${a}|${b}` : `${b}|${a}`);
  for (const e of graph.edges) {
    const key = canonicalEdgeKey(e.source, e.target, e.relation);
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight = Math.max(existing.weight, e.weight);
      for (const tid of e.trackIds) {
        if (!existing.trackIds.includes(tid)) existing.trackIds.push(tid);
      }
    } else {
      edgeMap.set(key, { ...e, trackIds: [...e.trackIds] });
    }
    connectedPairs.add(pairKey(e.source, e.target));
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
        fsrs: createInitialFsrsState(nowMs),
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
        fsrs: createInitialFsrsState(nowMs),
      });
    }
    const relation = rawEdge.relation || "relates_to";
    const key = canonicalEdgeKey(source, target, relation);
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight += 1;
      if (!existing.trackIds.includes(meta.trackId)) existing.trackIds.push(meta.trackId);
    } else {
      edgeMap.set(key, {
        source,
        target,
        relation,
        trackIds: [meta.trackId],
        weight: 1,
      });
    }
    connectedPairs.add(pairKey(source, target));
  }

  // If multiple concepts appeared in one turn with no explicit edges, link sequentially so the track graph stays connected.
  if (extracted.edges.length === 0 && touchedIds.length >= 2) {
    for (let i = 0; i < touchedIds.length - 1; i++) {
      const source = touchedIds[i];
      const target = touchedIds[i + 1];
      if (source === target) continue;
      if (!connectedPairs.has(pairKey(source, target))) {
        const key = canonicalEdgeKey(source, target, "relates_to");
        edgeMap.set(key, {
          source,
          target,
          relation: "relates_to",
          trackIds: [meta.trackId],
          weight: 1,
        });
        connectedPairs.add(pairKey(source, target));
      }
    }
  }

  const nextEdges = Array.from(edgeMap.values());

  // Apply FIRe fractional credit along prerequisite edges for passed quiz outcomes.
  for (const passed of passedOutcomes) {
    const baseDecay = passed.rating === 4 ? 0.65 : 0.55;
    const edges = meta.projectId ? projectEdges(nextEdges, nodeMap, meta.projectId) : nextEdges;
    const weights = computePrerequisiteWeights(passed.id, edges, baseDecay, 4);
    for (const [prereqId, weight] of weights.entries()) {
      const prereq = nodeMap.get(prereqId);
      if (!prereq) continue;
      const { state } = applyImplicitRepetition(prereq.fsrs, weight, nowMs);
      prereq.fsrs = state;
    }
  }

  return {
    version: 1,
    updatedAt: now,
    ...(graph.revision ? { revision: graph.revision } : {}),
    nodes: Array.from(nodeMap.values()),
    edges: nextEdges,
  };
}

export function getDueConcepts(graph: KnowledgeGraphData, now = Date.now()): ConceptNode[] {
  return graph.nodes
    .flatMap((node) => {
      const fsrs = ensureNodeFsrs(node, now);
      const dueMs = Date.parse(fsrs.dueAt);
      const isDue = node.mastery === "gap" || (Number.isFinite(dueMs) && dueMs <= now);
      return isDue ? [{ node, dueMs: Number.isFinite(dueMs) ? dueMs : now - DAY_MS }] : [];
    })
    .toSorted((a, b) => a.dueMs - b.dueMs)
    .map(({ node }) => node);
}

export const REVIEW_BATCH_SIZE = 5;

export function reviewQueue(graph: KnowledgeGraphData, projectId?: string, trackId?: string, nowMs = Date.now(), maxTargets = REVIEW_BATCH_SIZE) {
  const nodes = graph.nodes.filter(n =>
    (!projectId || n.projectIds.includes(projectId)) && (!trackId || n.trackIds.includes(trackId)));
  const ids = new Set(nodes.map(n => n.id));
  const edges = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target) && (!trackId || e.trackIds.includes(trackId)));
  const scoped = { ...graph, nodes, edges };
  return { scoped, due: getDueConcepts(scoped, nowMs), triage: getGraphTriagePlan(scoped, {nowMs, maxTargets}) };
}

export function nextReview({triage, scoped}: ReturnType<typeof reviewQueue>) {
  if (triage.targets[0]) return {label: triage.targets[0].label, dueAt: null};
  let next: {label: string; dueAt: string} | undefined;
  for (const node of scoped.nodes) {
    const dueAt = node.fsrs?.dueAt;
    if (dueAt && Number.isFinite(Date.parse(dueAt)) && (!next || Date.parse(dueAt) < Date.parse(next.dueAt))) {
      next = {label: node.label, dueAt};
    }
  }
  return next;
}

export function evidenceLabel(evidence: ConceptEvidence) {
  if (evidence.turnId.startsWith("review-")) return evidence.outcome === "gap" ? "Self-rated gap" : "Self-rated recall";
  if (evidence.outcome === "transferred") return "Applied in a new example";
  if (evidence.outcome === "recalled") return "Recalled from memory";
  if (evidence.outcome === "gap") return "Misconception";
  return "Study note";
}

/**
 * Builds a guilt-free compressed TriagePlan + Knowledge Frontier for `graph`.
 */
export function getGraphTriagePlan(
  graph: KnowledgeGraphData,
  options?: { nowMs?: number; maxTargets?: number; scopeNodeIds?: Set<string> },
): TriagePlan {
  const nowMs = options?.nowMs ?? Date.now();
  const nodes = (
    options?.scopeNodeIds
      ? graph.nodes.filter((n) => options.scopeNodeIds!.has(n.id))
      : graph.nodes
  ).map((n) => ({
    id: n.id,
    label: n.label,
    summary: n.summary,
    mastery: n.mastery,
    fsrs: ensureNodeFsrs(n, nowMs),
    recallPrompt: getNodePrimaryPrompt(n),
  }));

  return buildTriagePlan(nodes, graph.edges, {
    nowMs,
    maxTargets: options?.maxTargets ?? REVIEW_BATCH_SIZE,
  });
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
      ...(typeof parsed.revision === "string" && parsed.revision ? { revision: parsed.revision } : {}),
      ...(parsed.tombstones && typeof parsed.tombstones === "object" && !Array.isArray(parsed.tombstones)
        ? { tombstones: parsed.tombstones }
        : {}),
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

const KNOWLEDGE_GRAPH_CHANNEL = "mellon-knowledge-graph-sync:v1";

/**
 * Notifies sibling windows/tabs (e.g., Electron main window + tray micro-drill)
 * that the authoritative knowledge graph changed on the server.
 */
export function broadcastKnowledgeGraphUpdate(graph: KnowledgeGraphData): void {
  if (typeof window === "undefined") return;
  saveKnowledgeGraph(graph);
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(KNOWLEDGE_GRAPH_CHANNEL);
      ch.postMessage({ type: "graph-updated", graph });
      ch.close();
    } catch {
      // ignore unsupported channel errors
    }
  }
}

export function subscribeKnowledgeGraphSync(
  handler: (graph: KnowledgeGraphData) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(KNOWLEDGE_GRAPH_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; graph?: KnowledgeGraphData } | undefined;
        if (data?.type === "graph-updated" && data.graph && Array.isArray(data.graph.nodes)) {
          handler(data.graph);
        }
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== KNOWLEDGE_GRAPH_STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as KnowledgeGraphData;
      if (parsed && Array.isArray(parsed.nodes)) handler(parsed);
    } catch {
      // ignore corrupt storage value
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener("storage", onStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore
      }
    }
  };
}

function pickFresherFsrs(
  serverFsrs: ConceptFsrsState,
  incomingFsrs: ConceptFsrsState,
): ConceptFsrsState {
  const sRev = serverFsrs.reps + serverFsrs.lapses;
  const iRev = incomingFsrs.reps + incomingFsrs.lapses;
  const sTime = Date.parse(serverFsrs.lastReviewAt || "");
  const iTime = Date.parse(incomingFsrs.lastReviewAt || "");
  if (iRev > sRev) return incomingFsrs;
  if (sRev > iRev) return serverFsrs;
  if (Number.isFinite(iTime) && Number.isFinite(sTime) && iTime !== sTime) {
    return iTime > sTime ? incomingFsrs : serverFsrs;
  }
  // Equal explicit review counts and equal timestamps (e.g. non-due FIRe implicit
  // credit): preserve whichever state accumulated more stability/credit or a later due date.
  const sDue = Date.parse(serverFsrs.dueAt || "");
  const iDue = Date.parse(incomingFsrs.dueAt || "");
  if (
    serverFsrs.stability > incomingFsrs.stability ||
    serverFsrs.implicitCredit > incomingFsrs.implicitCredit ||
    (Number.isFinite(sDue) && Number.isFinite(iDue) && sDue > iDue)
  ) {
    return serverFsrs;
  }
  return incomingFsrs;
}

function getNodeLatestTimestampMs(node: ConceptNode): number {
  let maxMs = Number.NEGATIVE_INFINITY;
  const consider = (iso?: string) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
  };
  consider(node.updatedAt);
  consider(node.fsrs?.lastReviewAt);
  for (const ev of node.evidence ?? []) {
    consider(ev.timestamp);
  }
  return maxMs;
}

const MAX_TOMBSTONES = 500;
const TOMBSTONE_TTL_MS = 90 * DAY_MS;

function pruneTombstones(
  tombstones: Record<string, string>,
  nowMs: number,
): Record<string, string> | undefined {
  const entries = Object.entries(tombstones)
    .filter(([, iso]) => {
      const ts = Date.parse(iso);
      return Number.isFinite(ts) && nowMs - ts <= TOMBSTONE_TTL_MS;
    })
    .toSorted((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
    .slice(0, MAX_TOMBSTONES);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function mergeTwoConceptNodes(
  server: ConceptNode,
  incoming: ConceptNode,
  nowMs: number,
): ConceptNode {
  const sFsrs = ensureNodeFsrs(server, nowMs);
  const iFsrs = ensureNodeFsrs(incoming, nowMs);
  const fsrs = pickFresherFsrs(sFsrs, iFsrs);

  const trackIds = Array.from(new Set([...server.trackIds, ...incoming.trackIds]));
  const projectIds = Array.from(new Set([...server.projectIds, ...incoming.projectIds]));

  const evByTurn = new Map<string, ConceptEvidence>();
  for (const ev of server.evidence) evByTurn.set(`${ev.trackId}:${ev.turnId}`, ev);
  for (const ev of incoming.evidence) {
    const key = `${ev.trackId}:${ev.turnId}`;
    if (!evByTurn.get(key)?.outcome || ev.outcome) evByTurn.set(key,ev);
  }
  const evidence = Array.from(evByTurn.values()).toSorted(
    (a, b) => Date.parse(a.timestamp || "") - Date.parse(b.timestamp || ""),
  );

  const promptByQuestion = new Map<string, RecallPromptItem>();
  for (const p of server.recallPrompts ?? []) promptByQuestion.set(p.question.toLowerCase(), p);
  for (const p of incoming.recallPrompts ?? []) promptByQuestion.set(p.question.toLowerCase(), p);
  const recallPrompts = Array.from(promptByQuestion.values()).slice(0, 6);

  const sUpdated = Date.parse(server.updatedAt || "");
  const iUpdated = Date.parse(incoming.updatedAt || "");
  const incomingIsNewer =
    Number.isFinite(iUpdated) && (!Number.isFinite(sUpdated) || iUpdated >= sUpdated);

  let mastery: MasteryLevel;
  let manualOverride: boolean | undefined;
  const authoritativeOverride = incomingIsNewer
    ? incoming.manualOverride
    : server.manualOverride;

  if (authoritativeOverride === true) {
    manualOverride = true;
    mastery = incomingIsNewer ? incoming.mastery : server.mastery;
  } else if (authoritativeOverride === false) {
    manualOverride = false;
    if (fsrs === sFsrs && sFsrs.reps + sFsrs.lapses > iFsrs.reps + iFsrs.lapses) {
      mastery = server.mastery;
    } else if (fsrs === iFsrs && iFsrs.reps + iFsrs.lapses > sFsrs.reps + sFsrs.lapses) {
      mastery = incoming.mastery;
    } else {
      mastery = incomingIsNewer ? incoming.mastery : server.mastery;
    }
  } else {
    manualOverride = undefined;
    if (fsrs === sFsrs && sFsrs.reps + sFsrs.lapses > iFsrs.reps + iFsrs.lapses) {
      mastery = server.mastery;
    } else if (fsrs === iFsrs && iFsrs.reps + iFsrs.lapses > sFsrs.reps + sFsrs.lapses) {
      mastery = incoming.mastery;
    } else {
      mastery = incomingIsNewer ? incoming.mastery : server.mastery;
    }
  }

  return {
    ...server,
    ...incoming,
    summary:
      incoming.summary && incoming.summary.length >= (server.summary?.length ?? 0)
        ? incoming.summary
        : server.summary,
    mastery,
    ...(manualOverride !== undefined ? { manualOverride } : { manualOverride: undefined }),
    trackIds,
    projectIds,
    evidence,
    recallPrompts: recallPrompts.length > 0 ? recallPrompts : undefined,
    fsrs,
    updatedAt: incomingIsNewer ? incoming.updatedAt : server.updatedAt,
  };
}

/**
 * Reconciles an incoming client graph against the authoritative SQLite graph so
 * concurrent updates (e.g., grading in the micro-drill popover while a study
 * track updates in the main window) never silently erase review progress.
 */
export function reconcileKnowledgeGraphs(
  server: KnowledgeGraphData,
  incoming: KnowledgeGraphData,
  deletedNodeIds: readonly string[] = [],
  nowMs = Date.now(),
  deletedEdgeKeys: readonly string[] = [],
): KnowledgeGraphData {
  const deleted = new Set(deletedNodeIds);
  const tombstones: Record<string, string> = { ...server.tombstones };
  const serverById = new Map<string, ConceptNode>();
  for (const node of server.nodes) serverById.set(node.id, node);

  for (const id of deleted) {
    const existing = serverById.get(id);
    const existingTs = existing ? getNodeLatestTimestampMs(existing) : Number.NEGATIVE_INFINITY;
    const prevTombTs = tombstones[id] ? Date.parse(tombstones[id]) : Number.NEGATIVE_INFINITY;
    const deleteMs = Math.max(
      nowMs,
      Number.isFinite(existingTs) ? existingTs : nowMs,
      Number.isFinite(prevTombTs) ? prevTombTs : nowMs,
    );
    tombstones[id] = new Date(deleteMs).toISOString();
  }

  const incomingObservedServerRev = Boolean(
    server.revision && incoming.revision && incoming.revision === server.revision,
  );
  const suppressedIds = new Set<string>(deleted);
  const nodeMap = new Map<string, ConceptNode>();

  for (const node of server.nodes) {
    if (deleted.has(node.id)) continue;
    nodeMap.set(node.id, node);
  }
  for (const node of incoming.nodes) {
    if (deleted.has(node.id)) continue;
    const existing = nodeMap.get(node.id);
    if (existing) {
      nodeMap.set(node.id, mergeTwoConceptNodes(existing, node, nowMs));
      delete tombstones[node.id];
      continue;
    }
    const tombIso = tombstones[node.id];
    if (tombIso) {
      const tombMs = Date.parse(tombIso);
      const incomingMs = getNodeLatestTimestampMs(node);
      const isIntentionalRelearn =
        incomingObservedServerRev ||
        (Number.isFinite(incomingMs) && Number.isFinite(tombMs) && incomingMs > tombMs);
      if (!isIntentionalRelearn) {
        suppressedIds.add(node.id);
        continue;
      }
      delete tombstones[node.id];
    }
    nodeMap.set(node.id, { ...node, fsrs: ensureNodeFsrs(node, nowMs) });
  }

  const deletedEdges = new Set(deletedEdgeKeys);
  const edgeTombstones: Record<string, string> = { ...server.edgeTombstones };
  const nowIso = new Date(nowMs).toISOString();
  for (const key of deletedEdges) {
    edgeTombstones[key] = nowIso;
  }

  const incomingUpdatedMs = Date.parse(incoming.updatedAt || "");
  const edgeMap = new Map<string, ConceptEdge>();
  const addEdge = (edge: ConceptEdge, fromIncoming: boolean) => {
    if (
      suppressedIds.has(edge.source) ||
      suppressedIds.has(edge.target) ||
      (tombstones[edge.source] && !nodeMap.has(edge.source)) ||
      (tombstones[edge.target] && !nodeMap.has(edge.target))
    ) {
      return;
    }
    const key = canonicalEdgeKey(edge.source, edge.target, edge.relation);
    if (deletedEdges.has(key)) return;
    if (fromIncoming && edgeTombstones[key]) {
      const tombMs = Date.parse(edgeTombstones[key]);
      const isIntentionalRecreate =
        incomingObservedServerRev ||
        (Number.isFinite(incomingUpdatedMs) && Number.isFinite(tombMs) && incomingUpdatedMs > tombMs);
      if (!isIntentionalRecreate) return;
      delete edgeTombstones[key];
    }
    const existing = edgeMap.get(key);
    if (existing) {
      edgeMap.set(key, {
        ...existing,
        weight: Math.max(existing.weight, edge.weight),
        trackIds: Array.from(new Set([...existing.trackIds, ...edge.trackIds])),
      });
    } else {
      edgeMap.set(key, { ...edge, trackIds: [...edge.trackIds] });
    }
  };

  for (const edge of server.edges) addEdge(edge, false);
  for (const edge of incoming.edges) addEdge(edge, true);

  const nextTombstones = pruneTombstones(tombstones, nowMs);
  const nextEdgeTombstones = pruneTombstones(edgeTombstones, nowMs);
  return {
    version: 1,
    updatedAt: nowIso,
    ...(nextTombstones ? { tombstones: nextTombstones } : {}),
    ...(nextEdgeTombstones ? { edgeTombstones: nextEdgeTombstones } : {}),
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
  };
}

export const MASTERY_COLORS: Record<MasteryLevel, string> = {
  mastered: "#4ade80",
  practiced: "#c9a86a",
  introduced: "#94a3b8",
  gap: "#f87171",
};

export const MASTERY_COLORS_LIGHT: Record<MasteryLevel, string> = {
  mastered: "#15733c",
  practiced: "#845c12",
  introduced: "#606676",
  gap: "#ac3921",
};

export const MASTERY_COLOR_VARS: Record<MasteryLevel, string> = {
  mastered: "var(--kg-mastered)",
  practiced: "var(--kg-practiced)",
  introduced: "var(--kg-introduced)",
  gap: "var(--kg-gap)",
};

export function needsConceptConsolidation(graph: KnowledgeGraphData): boolean {
  return graph.nodes.some((node) => canonicalConceptId(node.id) !== node.id);
}

export function consolidateConcepts(graph:KnowledgeGraphData): KnowledgeGraphData {
  if (!needsConceptConsolidation(graph)) return graph;
  const nodes = new Map<string,ConceptNode>();
  for (const node of graph.nodes) {
    const id = canonicalConceptId(node.id);
    const prior = nodes.get(id);
    const next = {...node,id};
    if (!prior) { nodes.set(id,next); continue; }
    const merged = mergeTwoConceptNodes(prior,next,Date.now());
    const manual = [prior,next].filter(n=>n.manualOverride).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
    const outcomes = merged.evidence.filter(e=>e.outcome);
    if (outcomes.length > Math.max(prior.evidence.filter(e=>e.outcome).length,next.evidence.filter(e=>e.outcome).length))
      merged.fsrs = ensureNodeFsrs({...merged,fsrs:undefined});
    merged.mastery = manual?.mastery ?? (outcomes.at(-1)?.outcome==="gap" ? "gap" :
      MASTERY_RANK[prior.mastery] > MASTERY_RANK[next.mastery] ? prior.mastery : next.mastery);
    nodes.set(id,merged);
  }
  const edges = new Map<string,ConceptEdge>();
  for(const edge of graph.edges) {
    const source=canonicalConceptId(edge.source),target=canonicalConceptId(edge.target);
    if(source===target) continue;
    const key=canonicalEdgeKey(source,target,edge.relation);
    const prior=edges.get(key);
    edges.set(key,{...edge,source,target,
      weight:Math.max(prior?.weight??0,edge.weight),trackIds:[...new Set([...(prior?.trackIds??[]),...edge.trackIds])]});
  }
  return {...graph,nodes:[...nodes.values()],edges:[...edges.values()]};
}
