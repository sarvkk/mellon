/**
 * FSRS v5-inspired spaced repetition scheduler + FIRe (Fractional Implicit
 * Repetition) + Guilt-Free Backlog Triage for Mellon's Knowledge Graph.
 *
 * Pure TypeScript, zero runtime dependencies, deterministic given `nowMs`.
 */

export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again (gap), 2=Hard, 3=Good (recalled), 4=Easy (confident)
export type FsrsCardState = "new" | "learning" | "review" | "relearning";

export const FSRS_RATING_OPTIONS: ReadonlyArray<{
  rating: FsrsRating;
  label: string;
  sublabel: string;
  toastLabel: string;
}> = [
  { rating: 1, label: "Again", sublabel: "Gap", toastLabel: "Again (reset)" },
  { rating: 2, label: "Hard", sublabel: "Shaky", toastLabel: "Hard" },
  { rating: 3, label: "Good", sublabel: "Recalled", toastLabel: "Good" },
  { rating: 4, label: "Easy", sublabel: "Confident", toastLabel: "Easy (confident)" },
];

export interface ConceptFsrsState {
  /** Memory stability in days (elapsed time until retrievability drops to 90%). */
  stability: number;
  /** Item difficulty in [1, 10]. */
  difficulty: number;
  /** Successful explicit review count. */
  reps: number;
  /** Forgotten / gap count. */
  lapses: number;
  /** Accumulated fractional FIRe credit from advanced dependents. */
  implicitCredit: number;
  /** Current scheduling state. */
  state: FsrsCardState;
  /** ISO timestamp of the latest explicit or implicit review. */
  lastReviewAt: string;
  /** ISO timestamp when retrievability reaches target retention. */
  dueAt: string;
}

export interface RecallPromptItem {
  id: string;
  question: string;
  hint?: string;
  expectedInvariant?: string;
  createdAt: string;
  source: "tutor" | "pack" | "fallback";
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_TARGET_RETENTION = 0.9;

// FSRS-4.5 / v5 power-law forgetting curve constants:
// R(t, S) = (1 + FACTOR * t / S) ^ DECAY
// Chosen so R(S, S) = (1 + 19/81)^(-0.5) = (100/81)^(-0.5) = 0.9 exactly.
const FSRS_DECAY = -0.5;
const FSRS_FACTOR = 19 / 81;

// Default FSRS v5 weights (subset used for D/S updates, bounded for stability).
const INITIAL_STABILITY: Record<FsrsRating, number> = {
  1: 0.4, // Again
  2: 1.2, // Hard
  3: 3.0, // Good
  4: 7.0, // Easy (transfer)
};

const INITIAL_DIFFICULTY: Record<FsrsRating, number> = {
  1: 7.2,
  2: 6.1,
  3: 4.9,
  4: 3.4,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes retrievability R in [0, 1] after `elapsedDays` with stability `S`.
 */
export function computeRetrievability(elapsedDays: number, stability: number): number {
  const s = Math.max(0.1, stability);
  const t = Math.max(0, elapsedDays);
  if (t === 0) return 1;
  return clamp(Math.pow(1 + (FSRS_FACTOR * t) / s, FSRS_DECAY), 0, 1);
}

/**
 * Computes the review interval in days for a given stability and target retention.
 * For targetRetention = 0.9, interval === stability.
 */
export function intervalForRetention(
  stability: number,
  targetRetention = DEFAULT_TARGET_RETENTION,
): number {
  const s = Math.max(0.25, stability);
  const r = clamp(targetRetention, 0.7, 0.97);
  const factor = (Math.pow(r, 1 / FSRS_DECAY) - 1) / FSRS_FACTOR;
  return clamp(s * factor, 0.25, 3650);
}

/**
 * Creates initial FSRS state for a newly introduced concept (due in 1 day).
 */
export function createInitialFsrsState(nowMs = Date.now()): ConceptFsrsState {
  const stability = 1.0;
  return {
    stability,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    implicitCredit: 0,
    state: "new",
    lastReviewAt: new Date(nowMs).toISOString(),
    dueAt: new Date(nowMs + stability * DAY_MS).toISOString(),
  };
}

export function outcomeToFsrsRating(outcome: "recalled" | "transferred" | "gap"): FsrsRating {
  if (outcome === "gap") return 1;
  if (outcome === "transferred") return 4;
  return 3;
}

export function getStateRetrievability(state: ConceptFsrsState, nowMs = Date.now()): number {
  const lastMs = Date.parse(state.lastReviewAt);
  if (!Number.isFinite(lastMs)) return 0;
  const elapsedDays = Math.max(0, (nowMs - lastMs) / DAY_MS);
  return computeRetrievability(elapsedDays, state.stability);
}

export function scheduleFsrsReview(
  prev: ConceptFsrsState | undefined,
  rating: FsrsRating,
  nowMs = Date.now(),
  targetRetention = DEFAULT_TARGET_RETENTION,
): ConceptFsrsState {
  const nowIso = new Date(nowMs).toISOString();

  if (!prev || prev.state === "new") {
    const stability = INITIAL_STABILITY[rating];
    const difficulty = INITIAL_DIFFICULTY[rating];
    const interval = intervalForRetention(stability, targetRetention);
    return {
      stability: round2(stability),
      difficulty: round2(difficulty),
      reps: rating === 1 ? 0 : 1,
      lapses: rating === 1 ? 1 : 0,
      implicitCredit: 0,
      state: rating === 1 ? "learning" : "review",
      lastReviewAt: nowIso,
      dueAt: new Date(nowMs + interval * DAY_MS).toISOString(),
    };
  }

  const lastMs = Date.parse(prev.lastReviewAt);
  const elapsedDays = Number.isFinite(lastMs) ? Math.max(0, (nowMs - lastMs) / DAY_MS) : prev.stability;
  const r = computeRetrievability(elapsedDays, prev.stability);

  // Difficulty update with gentle mean reversion toward 5.0.
  const deltaD = -(rating - 3) * 0.65;
  const rawD = prev.difficulty + deltaD;
  const nextDifficulty = clamp(0.92 * rawD + 0.08 * 5.0, 1.0, 10.0);

  let nextStability: number;
  let nextReps = prev.reps;
  let nextLapses = prev.lapses;
  let nextState: FsrsCardState = prev.state;

  if (rating === 1) {
    // Lapse / gap: shrink stability cleanly while preserving partial memory trace.
    nextLapses += 1;
    nextState = "relearning";
    const forgetScale = Math.pow(nextDifficulty, -0.3) * Math.pow(prev.stability + 1, 0.25) * Math.exp(0.35 * (1 - r));
    nextStability = clamp(Math.min(prev.stability * 0.45, Math.max(0.5, forgetScale)), 0.4, 7.0);
  } else {
    nextReps += 1;
    nextState = "review";
    // FSRS recall stability gain: larger boost when recalled near/after decay threshold.
    const hardPenalty = rating === 2 ? 0.65 : 1.0;
    const easyBonus = rating === 4 ? 1.38 : 1.0;
    const gainFactor =
      1 +
      Math.exp(1.1) *
        (11 - nextDifficulty) *
        Math.pow(Math.max(0.5, prev.stability), -0.15) *
        (Math.exp(0.95 * (1 - r)) - 1 + 0.18) *
        hardPenalty *
        easyBonus;
    nextStability = clamp(prev.stability * Math.max(1.12, gainFactor), 0.5, 3650);
  }

  const interval = intervalForRetention(nextStability, targetRetention);
  return {
    stability: round2(nextStability),
    difficulty: round2(nextDifficulty),
    reps: nextReps,
    lapses: nextLapses,
    implicitCredit: 0,
    state: nextState,
    lastReviewAt: nowIso,
    dueAt: new Date(nowMs + interval * DAY_MS).toISOString(),
  };
}

/**
 * Applies a Fractional Implicit Repetition (FIRe) credit `fraction` in (0, 1]
 * to a prerequisite concept when an advanced dependent concept was passed.
 */
export function applyImplicitRepetition(
  prev: ConceptFsrsState | undefined,
  fraction: number,
  nowMs = Date.now(),
  targetRetention = DEFAULT_TARGET_RETENTION,
): { state: ConceptFsrsState; knockedOutDue: boolean } {
  const f = clamp(fraction, 0, 1);
  const base = prev ?? createInitialFsrsState(nowMs);
  if (f <= 0.01) return { state: base, knockedOutDue: false };

  const wasDue = Date.parse(base.dueAt) <= nowMs;
  const fullPass = scheduleFsrsReview(base, 3, nowMs, targetRetention);
  const blendedStability = round2(
    Math.max(base.stability, base.stability + (fullPass.stability - base.stability) * f),
  );
  const nextCredit = round2(base.implicitCredit + f);

  // If the node was due (or accumulated >= 0.5 implicit credit), push its clock
  // forward proportionally so mastering advanced concepts knocks out prerequisite debt.
  const prevLastMs = Date.parse(base.lastReviewAt);
  const effectiveLastMs =
    wasDue || nextCredit >= 0.5
      ? Math.round((Number.isFinite(prevLastMs) ? prevLastMs : nowMs) + (nowMs - (Number.isFinite(prevLastMs) ? prevLastMs : nowMs)) * Math.min(1, Math.max(f, 0.75)))
      : Number.isFinite(prevLastMs)
        ? prevLastMs
        : nowMs;

  const intervalDays = intervalForRetention(blendedStability, targetRetention);
  const candidateDueMs = effectiveLastMs + intervalDays * DAY_MS;
  const prevDueMs = Date.parse(base.dueAt);
  const finalDueMs = Math.max(Number.isFinite(prevDueMs) ? prevDueMs : 0, candidateDueMs);

  const nextState: ConceptFsrsState = {
    ...base,
    stability: blendedStability,
    implicitCredit: nextCredit >= 1 ? round2(nextCredit - 1) : nextCredit,
    state: base.state === "new" && nextCredit >= 0.5 ? "review" : base.state,
    lastReviewAt: new Date(effectiveLastMs).toISOString(),
    dueAt: new Date(finalDueMs).toISOString(),
  };

  const knockedOutDue = wasDue && finalDueMs > nowMs;
  return { state: nextState, knockedOutDue };
}

export interface FireGraphEdge {
  source: string;
  target: string;
  relation: string;
}

export function buildPrerequisiteIndex(edges: readonly FireGraphEdge[]): Map<string, string[]> {
  const incoming = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.relation !== "prerequisite") continue;
    const list = incoming.get(edge.target) ?? [];
    list.push(edge.source);
    incoming.set(edge.target, list);
  }
  return incoming;
}

/**
 * Walks backwards from `targetId` along `prerequisite` edges (source -> target)
 * returning each reachable prerequisite with its highest propagated FIRe weight.
 */
export function computePrerequisiteWeights(
  targetId: string,
  edgesOrIndex: readonly FireGraphEdge[] | Map<string, string[]>,
  baseDecay = 0.55,
  maxDepth = 4,
): Map<string, number> {
  const incoming =
    edgesOrIndex instanceof Map ? edgesOrIndex : buildPrerequisiteIndex(edgesOrIndex);

  const weights = new Map<string, number>();
  const queue: Array<{ id: string; depth: number; weight: number }> = [
    { id: targetId, depth: 0, weight: 1 },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;
    const prereqs = incoming.get(current.id) ?? [];
    for (const prereqId of prereqs) {
      if (prereqId === targetId) continue;
      const nextWeight = round2(current.weight * baseDecay);
      if (nextWeight < 0.08) continue;
      const existing = weights.get(prereqId) ?? 0;
      if (nextWeight > existing) {
        weights.set(prereqId, nextWeight);
        queue.push({ id: prereqId, depth: current.depth + 1, weight: nextWeight });
      }
    }
  }
  return weights;
}

export interface TriageNodeInput {
  id: string;
  label: string;
  summary: string;
  mastery: "introduced" | "practiced" | "mastered" | "gap";
  fsrs: ConceptFsrsState;
  recallPrompt?: RecallPromptItem;
}

export interface TriageTarget {
  conceptId: string;
  label: string;
  summary: string;
  mastery: "introduced" | "practiced" | "mastered" | "gap";
  retrievability: number;
  stabilityDays: number;
  overdueDays: number;
  knocksOutIds: string[];
  reason: string;
  prompt: RecallPromptItem;
}

export interface FrontierCandidate {
  conceptId: string;
  label: string;
  summary: string;
  prerequisiteCount: number;
}

export interface TriagePlan {
  generatedAt: string;
  totalDue: number;
  compressedCount: number;
  eliminatedByFire: number;
  targets: TriageTarget[];
  frontier: FrontierCandidate[];
}

export function buildFallbackRecallPrompt(
  conceptId: string,
  label: string,
  summary: string,
): RecallPromptItem {
  const cleanSummary = summary.trim();
  return {
    id: `fallback-${conceptId}`,
    question: cleanSummary
      ? `Without looking up notes, explain the core invariant of "${label}" and give one concrete scenario where breaking it causes a failure.`
      : `From memory, what problem does "${label}" solve, and what breaks if you remove it?`,
    hint: cleanSummary ? `Anchor your answer around: ${cleanSummary.slice(0, 120)}` : undefined,
    expectedInvariant: cleanSummary || undefined,
    createdAt: new Date(0).toISOString(),
    source: "fallback",
  };
}

/**
 * Guilt-Free Backlog Compression:
 * Collapses arbitrarily large overdue queues into `maxTargets` high-leverage
 * frontier checks whose FIRe propagation knocks out overdue prerequisites.
 */
export function buildTriagePlan(
  nodes: readonly TriageNodeInput[],
  edges: readonly FireGraphEdge[],
  options?: { nowMs?: number; maxTargets?: number },
): TriagePlan {
  const nowMs = options?.nowMs ?? Date.now();
  const maxTargets = Math.max(1, options?.maxTargets ?? 5);

  const nodeMap = new Map<string, TriageNodeInput>();
  for (const n of nodes) nodeMap.set(n.id, n);

  const dueNodes = nodes.filter((n) => {
    const dueMs = Date.parse(n.fsrs.dueAt);
    return n.mastery === "gap" || (Number.isFinite(dueMs) && dueMs <= nowMs);
  });
  const dueSet = new Set(dueNodes.map((n) => n.id));

  // Build the prerequisite index once per plan instead of once per due node.
  const prereqsByTarget = buildPrerequisiteIndex(edges);

  // Precompute which non-gap due prerequisites each due node can knock out via FIRe.
  // Misconceptions (`mastery === "gap"`) stay due until explicitly resolved.
  const knockMap = new Map<string, string[]>();
  for (const n of dueNodes) {
    const weights = computePrerequisiteWeights(n.id, prereqsByTarget, 0.55, 4);
    const knocks: string[] = [];
    for (const [prereqId, weight] of weights.entries()) {
      if (weight >= 0.25 && dueSet.has(prereqId) && nodeMap.get(prereqId)?.mastery !== "gap") {
        knocks.push(prereqId);
      }
    }
    knockMap.set(n.id, knocks);
  }

  // Greedy set-cover favoring gap nodes and highest FIRe knock-out leverage.
  const covered = new Set<string>();
  const targets: TriageTarget[] = [];
  const remaining = new Set(dueNodes.map((n) => n.id));

  while (targets.length < maxTargets && remaining.size > 0) {
    let bestId: string | null = null;
    let bestScore = -Infinity;

    for (const id of remaining) {
      const node = nodeMap.get(id)!;
      const knocks = (knockMap.get(id) ?? []).filter((k) => !covered.has(k));
      const retrievability = getStateRetrievability(node.fsrs, nowMs);
      const dueMs = Date.parse(node.fsrs.dueAt);
      const overdueDays = Number.isFinite(dueMs) ? Math.max(0, (nowMs - dueMs) / DAY_MS) : 0;

      // Score: knock-out leverage dominates, with gap priority and decay urgency.
      const gapBonus = node.mastery === "gap" ? 3.5 : 0;
      const leverageBonus = knocks.length * 4.0;
      const decayUrgency = (1 - retrievability) * 2.5 + Math.min(overdueDays / 14, 1.5);
      const score = gapBonus + leverageBonus + decayUrgency;

      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }

    if (!bestId) break;
    const chosen = nodeMap.get(bestId)!;
    const knocks = (knockMap.get(bestId) ?? []).filter((k) => !covered.has(k));
    const retrievability = getStateRetrievability(chosen.fsrs, nowMs);
    const dueMs = Date.parse(chosen.fsrs.dueAt);
    const overdueDays = Number.isFinite(dueMs) ? round2(Math.max(0, (nowMs - dueMs) / DAY_MS)) : 0;

    const reason =
      knocks.length > 0
        ? `Frontier check — passing refreshes ${knocks.length} due prerequisite${knocks.length === 1 ? "" : "s"}`
        : chosen.mastery === "gap"
          ? "Active misconception / gap to close"
          : retrievability < 0.75
            ? `Memory fading (${Math.round(retrievability * 100)}% retrievability)`
            : "Scheduled active recall";

    targets.push({
      conceptId: chosen.id,
      label: chosen.label,
      summary: chosen.summary,
      mastery: chosen.mastery,
      retrievability: round2(retrievability),
      stabilityDays: chosen.fsrs.stability,
      overdueDays,
      knocksOutIds: knocks,
      reason,
      prompt: chosen.recallPrompt ?? buildFallbackRecallPrompt(chosen.id, chosen.label, chosen.summary),
    });

    covered.add(bestId);
    remaining.delete(bestId);
    for (const k of knocks) {
      covered.add(k);
      remaining.delete(k);
    }
  }

  // Knowledge Frontier: non-due introduced concepts whose prerequisites are all practiced/mastered.
  const frontier: FrontierCandidate[] = [];
  for (const node of nodes) {
    if (node.mastery !== "introduced" || dueSet.has(node.id)) continue;
    const prereqs = prereqsByTarget.get(node.id) ?? [];
    const allReady = prereqs.every((pid) => {
      const p = nodeMap.get(pid);
      return p && (p.mastery === "practiced" || p.mastery === "mastered");
    });
    if (allReady) {
      frontier.push({
        conceptId: node.id,
        label: node.label,
        summary: node.summary,
        prerequisiteCount: prereqs.length,
      });
    }
  }

  const compressedCount = covered.size;
  const eliminatedByFire = Math.max(0, compressedCount - targets.length);

  return {
    generatedAt: new Date(nowMs).toISOString(),
    totalDue: dueNodes.length,
    compressedCount,
    eliminatedByFire,
    targets,
    frontier: frontier.slice(0, 6),
  };
}
