import {
  ensureNodeFsrs,
  getNodeRetrievability,
  type ConceptNode,
  type KnowledgeGraphData,
} from "@/lib/knowledge-graph";

export interface CalibrationBucket {
  level: 1 | 2 | 3 | 4;
  label: string;
  expectedPct: number;
  count: number;
  passedCount: number;
  actualPct: number | null;
}

export interface BlindSpotItem {
  conceptId: string;
  label: string;
  summary: string;
  overconfidentMisses: number;
  lastMissAt: string;
}

export interface CalibrationStats {
  sampleCount: number;
  /** 0-100 score derived from 1 - Brier score (higher is better calibrated). */
  calibrationScore: number | null;
  brierScore: number | null;
  overconfidenceCount: number;
  highConfidenceTotal: number;
  overconfidencePct: number | null;
  buckets: CalibrationBucket[];
  blindSpots: BlindSpotItem[];
}

const CONFIDENCE_META: ReadonlyArray<{
  level: 1 | 2 | 3 | 4;
  label: string;
  expectedProb: number;
}> = [
  { level: 1, label: "Guess", expectedProb: 0.25 },
  { level: 2, label: "Shaky", expectedProb: 0.5 },
  { level: 3, label: "Solid", expectedProb: 0.75 },
  { level: 4, label: "Bet money", expectedProb: 0.95 },
];

/**
 * Computes epistemic calibration (Brier score, confidence vs. actual accuracy
 * buckets, and overconfident blind spots) from timestamped ConceptEvidence.
 */
export function computeCalibrationStats(graph: KnowledgeGraphData): CalibrationStats {
  const bucketState = new Map<
    1 | 2 | 3 | 4,
    { count: number; passed: number; expectedProb: number; label: string }
  >();
  for (const meta of CONFIDENCE_META) {
    bucketState.set(meta.level, {
      count: 0,
      passed: 0,
      expectedProb: meta.expectedProb,
      label: meta.label,
    });
  }

  let sampleCount = 0;
  let brierSum = 0;
  let overconfidenceCount = 0;
  let highConfidenceTotal = 0;
  const blindSpots: BlindSpotItem[] = [];

  for (const node of graph.nodes) {
    let nodeOverconfidentMisses = 0;
    let lastMissAt = "";

    for (const ev of node.evidence) {
      if (!ev.confidence || !ev.outcome) continue;
      const meta = CONFIDENCE_META.find((m) => m.level === ev.confidence);
      if (!meta) continue;

      const actual = ev.outcome === "gap" ? 0 : 1;
      sampleCount += 1;
      brierSum += (meta.expectedProb - actual) ** 2;

      const bucket = bucketState.get(ev.confidence)!;
      bucket.count += 1;
      if (actual === 1) bucket.passed += 1;

      if (ev.confidence >= 3) {
        highConfidenceTotal += 1;
        if (actual === 0) {
          overconfidenceCount += 1;
          nodeOverconfidentMisses += 1;
          if (!lastMissAt || ev.timestamp > lastMissAt) {
            lastMissAt = ev.timestamp;
          }
        }
      }
    }

    if (nodeOverconfidentMisses > 0) {
      blindSpots.push({
        conceptId: node.id,
        label: node.label,
        summary: node.summary,
        overconfidentMisses: nodeOverconfidentMisses,
        lastMissAt,
      });
    }
  }

  blindSpots.sort(
    (a, b) =>
      b.overconfidentMisses - a.overconfidentMisses ||
      b.lastMissAt.localeCompare(a.lastMissAt),
  );

  const brierScore = sampleCount > 0 ? Math.round((brierSum / sampleCount) * 1000) / 1000 : null;
  const calibrationScore = brierScore !== null ? Math.max(0, Math.round((1 - brierScore) * 100)) : null;
  const overconfidencePct =
    highConfidenceTotal > 0 ? Math.round((overconfidenceCount / highConfidenceTotal) * 100) : null;

  const buckets: CalibrationBucket[] = CONFIDENCE_META.map((meta) => {
    const b = bucketState.get(meta.level)!;
    return {
      level: meta.level,
      label: meta.label,
      expectedPct: Math.round(meta.expectedProb * 100),
      count: b.count,
      passedCount: b.passed,
      actualPct: b.count > 0 ? Math.round((b.passed / b.count) * 100) : null,
    };
  });

  return {
    sampleCount,
    calibrationScore,
    brierScore,
    overconfidenceCount,
    highConfidenceTotal,
    overconfidencePct,
    buckets,
    blindSpots: blindSpots.slice(0, 6),
  };
}

const MEMORY_STOPWORDS = new Set([
  "the", "and", "for", "are", "was", "how", "why", "can", "not", "learn", "idk",
  "about", "after", "again", "build", "check", "could", "explain", "from", "have",
  "help", "into", "just", "know", "like", "make", "more", "need", "only", "please",
  "quiz", "should", "show", "some", "study", "teach", "tell", "that", "their", "them",
  "then", "there", "these", "they", "this", "using", "want", "what", "when", "where",
  "which", "while", "will", "with", "would", "your", "crucible", "feynman", "plan", "code",
]);

function tokenizeForMatch(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !MEMORY_STOPWORDS.has(t));
  return new Set(tokens);
}

export interface GraphMemoryBrief {
  promptSection: string;
  solidCount: number;
  gapCount: number;
  decayingCount: number;
  blindSpotCount: number;
}

/**
 * Retrieves the prompt-relevant local subgraph (direct lexical matches + 1-2 hop
 * prerequisites + active gaps + overconfident blind spots) and formats
 * a compact, bounded memory brief to close the KG -> Tutor loop.
 */
export function buildGraphMemoryContext(
  graph: KnowledgeGraphData,
  options: { prompt: string; objective?: string; focus?: string; projectId?: string; nowMs?: number; maxChars?: number },
): GraphMemoryBrief | null {
  if (!graph.nodes.length) return null;
  const nowMs = options.nowMs ?? Date.now();
  const maxChars = options.maxChars ?? 1100;
  const topicTokens = tokenizeForMatch([options.objective, options.focus].filter(Boolean).join(" "));
  const queryTokens = tokenizeForMatch(options.prompt);
  const calibration = computeCalibrationStats(graph);
  const blindSpotIds = new Set(calibration.blindSpots.map((b) => b.conceptId));

  const nodeById = new Map<string, ConceptNode>();
  for (const node of graph.nodes) nodeById.set(node.id, node);

  // Score direct lexical/project relevance.
  const scored = graph.nodes.map((node) => {
    const nodeTokens = tokenizeForMatch(node.label);
    const matches = (tokens: Set<string>) =>
      Array.from(tokens).filter(token => nodeTokens.has(token)).length;
    const topic = matches(topicTokens);
    const current = matches(queryTokens);
    const project = options.projectId && node.projectIds.includes(options.projectId);
    // A lone shared word such as "overflow" does not establish a prerequisite.
    const needed = Math.min(2, nodeTokens.size);
    const score = needed && (topic >= needed || current >= needed)
      ? topic * 4 + current * 2 + (project ? 1 : 0) : 0;
    return { node, score };
  });

  const seedIds = new Set<string>(
    scored
      .filter((s) => s.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((s) => s.node.id),
  );

  // Co-occurrence links are for navigation only. Follow explicit prerequisites upstream.
  const subgraphIds = new Set<string>(seedIds);
  const frontier = Array.from(seedIds);
  for (let hop = 0; hop < 2 && frontier.length > 0; hop++) {
    const nextWave: string[] = [];
    for (const edge of graph.edges) {
      if (edge.relation === "prerequisite" && frontier.includes(edge.target) && !subgraphIds.has(edge.source)) {
        subgraphIds.add(edge.source);
        nextWave.push(edge.source);
      }
    }
    frontier.splice(0, frontier.length, ...nextWave.slice(0, 8));
  }

  const relevantNodes = Array.from(subgraphIds)
    .map(id => nodeById.get(id))
    .filter((node): node is ConceptNode => Boolean(node));
  if (!relevantNodes.length) return null;

  const solid: ConceptNode[] = [];
  const gaps: ConceptNode[] = [];
  const decaying: Array<{ node: ConceptNode; retrPct: number }> = [];

  for (const node of relevantNodes) {
    const retr = getNodeRetrievability(node, nowMs);
    const retrPct = Math.round(retr * 100);
    const fsrs = ensureNodeFsrs(node, nowMs);
    if (node.mastery === "gap" || blindSpotIds.has(node.id)) {
      gaps.push(node);
    } else if (retr < 0.8 || Date.parse(fsrs.dueAt) <= nowMs) {
      decaying.push({ node, retrPct });
    } else if (node.mastery === "mastered" || node.mastery === "practiced") {
      solid.push(node);
    }
  }

  const blindSpotsToMention = calibration.blindSpots.filter(b => subgraphIds.has(b.conceptId));

  if (
    solid.length === 0 &&
    gaps.length === 0 &&
    decaying.length === 0 &&
    blindSpotsToMention.length === 0
  ) {
    return null;
  }

  const lines: string[] = [
    "Relevant memory (use silently):",
  ];

  if (solid.length > 0) {
    const items = solid
      .slice(0, 5)
      .map((n) => `${n.label} (${n.mastery})`)
      .join(", ");
    lines.push(`- Already solid (skip hand-holding, build on these): ${items}.`);
  }

  if (gaps.length > 0) {
    const items = gaps
      .slice(0, 4)
      .map((n) => {
        const isBlind = blindSpotIds.has(n.id);
        return isBlind ? `${n.label} [overconfident blind spot]` : n.label;
      })
      .join(", ");
    lines.push(`- Known gaps: ${items}.`);
  }

  if (decaying.length > 0) {
    const items = decaying
      .sort((a, b) => a.retrPct - b.retrPct)
      .slice(0, 4)
      .map(({ node, retrPct }) => `${node.label} (${retrPct}% recall)`)
      .join(", ");
    lines.push(
      `- Review only if relevant to the current step: ${items}.`,
    );
  }

  if (calibration.calibrationScore !== null && calibration.sampleCount >= 3) {
    lines.push(
      `- Calibration telemetry: ${calibration.calibrationScore}% calibration across ${calibration.sampleCount} checks${
        calibration.overconfidencePct !== null && calibration.overconfidencePct >= 25
          ? ` (${calibration.overconfidencePct}% high-confidence misses — challenge confident claims with counterexamples)`
          : ""
      }.`,
    );
  }

  const promptSection = lines.join("\n").slice(0, maxChars);
  return {
    promptSection,
    solidCount: solid.length,
    gapCount: gaps.length,
    decayingCount: decaying.length,
    blindSpotCount: blindSpotsToMention.length,
  };
}
