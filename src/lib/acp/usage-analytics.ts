import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type HarnessTurn,
  type UsageSnapshot,
} from "./protocol";
import type { LiveProviderQuota, LocalUsagePayload, LocalUsageRecord } from "./usage-store";

export type UsageRange = "24h" | "7d" | "30d" | "90d";

export interface ProviderUsageRow {
  agentId: AcpAgentId;
  sessions: number;
  tokens: number;
  costUsd: number;
  costSharePct: number;
  tokenSharePct: number;
  color: string;
}

export interface ModelBreakdownRow {
  key: string;
  agentId: AcpAgentId;
  model: string;
  costUsd: number;
  tokens: number;
  costSharePct: number;
  tokenSharePct: number;
  color: string;
}

export interface TimeBucket {
  key: string;
  label: string;
  startMs: number;
  totalCostUsd: number;
  totalTokens: number;
  byProviderCost: Partial<Record<AcpAgentId, number>>;
  byProviderTokens: Partial<Record<AcpAgentId, number>>;
}

export interface ProviderLimitBar {
  id: string;
  label: string;
  leftPct: number;
  pacePct?: number;
  resetLabel?: string;
  detail?: string;
}

export interface ProviderLimitGroup {
  agentId: AcpAgentId;
  status: "ok" | "auth_required" | "context_only";
  message?: string;
  bars: ProviderLimitBar[];
}

export interface UsageAnalyticsReport {
  range: UsageRange;
  providerFilter: "all" | AcpAgentId;
  totalSessions: number;
  totalEvents: number;
  totalCostUsd: number;
  processedTokens: number;
  cachedInputTokens: number;
  uncachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  otherOutputTokens: number;
  cacheSavingsUsd: number;
  costByType: {
    inputUsd: number;
    cacheReadUsd: number;
    outputUsd: number;
  };
  byProvider: ProviderUsageRow[];
  buckets: TimeBucket[];
  byModel: ModelBreakdownRow[];
  limits: ProviderLimitGroup[];
}

export const PROVIDER_CHART_COLORS: Record<AcpAgentId, string> = {
  agy: "#8b7cf6",
  claude: "#e07b53",
  codex: "#34d399",
  opencode: "#38bdf8",
  copilot: "#c084fc",
  grok: "#64748b",
  local: "#84cc16",
  api: "#fb923c",
};

const RANGE_MS: Record<UsageRange, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
};

export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 100_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
  return String(Math.round(n));
}

export function formatUsd(usd: number): string {
  if (usd <= 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function formatTokens(n: number): string {
  return formatCompactTokens(n);
}

export function formatCost(usd: number): string {
  return formatUsd(usd);
}

export function aggregateTrackUsage(
  turns: HarnessTurn[],
  fallbackLimit: number,
): UsageSnapshot {
  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let cachedReadTokens = 0;
  let totalTokens = 0;
  let contextUsed = 0;
  let contextLimit = fallbackLimit;
  let costUsd = 0;
  let estimated = false;
  let hasLive = false;

  for (const t of turns) {
    if (!t.usage) continue;
    inputTokens += t.usage.inputTokens;
    outputTokens += t.usage.outputTokens;
    reasoningTokens += t.usage.reasoningTokens;
    cachedReadTokens += t.usage.cachedReadTokens;
    totalTokens += t.usage.totalTokens;
    // Context window occupancy is the latest turn's live `contextUsed`, never a cumulative sum.
    if (t.usage.contextUsed > 0) {
      contextUsed = t.usage.contextUsed;
    } else if (t.usage.totalTokens > 0) {
      contextUsed = t.usage.totalTokens;
    }
    if (t.usage.contextLimit > 0) contextLimit = t.usage.contextLimit;
    costUsd += t.usage.costUsd;
    if (t.usage.estimated) estimated = true;
    else hasLive = true;
  }

  return {
    inputTokens,
    outputTokens,
    reasoningTokens,
    cachedReadTokens,
    totalTokens,
    contextUsed: Math.min(contextUsed, contextLimit),
    contextLimit,
    costUsd,
    currency: "USD",
    estimated: estimated && !hasLive,
  };
}

function estimateCostSplit(r: {
  inputTokens: number;
  cachedReadTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
}): {
  inputUsd: number;
  cacheReadUsd: number;
  outputUsd: number;
  cacheSavingsUsd: number;
} {
  const uncachedIn = Math.max(0, r.inputTokens - r.cachedReadTokens);
  const cachedIn = r.cachedReadTokens;
  const out = r.outputTokens + r.reasoningTokens;

  // Approximate cache savings (~$1.50/1M saved on cached reads vs uncached input).
  const cacheSavingsUsd = (cachedIn * 1.5) / 1_000_000;

  if (r.costUsd <= 0) {
    return { inputUsd: 0, cacheReadUsd: 0, outputUsd: 0, cacheSavingsUsd };
  }

  const wIn = uncachedIn * 1;
  const wCache = cachedIn * 0.1;
  const wOut = out * 4;
  const sum = wIn + wCache + wOut || 1;
  return {
    inputUsd: (r.costUsd * wIn) / sum,
    cacheReadUsd: (r.costUsd * wCache) / sum,
    outputUsd: (r.costUsd * wOut) / sum,
    cacheSavingsUsd,
  };
}

function buildTimeBuckets(range: UsageRange, nowMs: number): TimeBucket[] {
  const buckets: TimeBucket[] = [];
  if (range === "24h") {
    const endHour = new Date(nowMs);
    endHour.setMinutes(0, 0, 0);
    const endMs = endHour.getTime();
    for (let i = 23; i >= 0; i--) {
      const startMs = endMs - i * 3600_000;
      const d = new Date(startMs);
      const hh = String(d.getHours()).padStart(2, "0");
      buckets.push({
        key: d.toISOString().slice(0, 13),
        label: `${hh}:00`,
        startMs,
        totalCostUsd: 0,
        totalTokens: 0,
        byProviderCost: {},
        byProviderTokens: {},
      });
    }
    return buckets;
  }

  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const endDay = new Date(nowMs);
  endDay.setHours(0, 0, 0, 0);
  const endMs = endDay.getTime();
  for (let i = days - 1; i >= 0; i--) {
    const startMs = endMs - i * 86_400_000;
    const d = new Date(startMs);
    const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    buckets.push({
      key: d.toISOString().slice(0, 10),
      label,
      startMs,
      totalCostUsd: 0,
      totalTokens: 0,
      byProviderCost: {},
      byProviderTokens: {},
    });
  }
  return buckets;
}

function turnsToRecords(
  turnsByTrack: Record<string, HarnessTurn[]>,
  providersCoveredByDisk: Set<AcpAgentId>,
): LocalUsageRecord[] {
  const out: LocalUsageRecord[] = [];
  for (const [trackId, turns] of Object.entries(turnsByTrack)) {
    for (const turn of turns) {
      if (!turn.usage) continue;
      // Avoid double-counting providers whose real local SQLite DB is already loaded.
      if (providersCoveredByDisk.has(turn.agentId)) continue;
      const u: UsageSnapshot = turn.usage;
      out.push({
        id: `turn:${turn.id}`,
        agentId: turn.agentId,
        sessionId: trackId,
        model: turn.model || ACP_AGENTS[turn.agentId].command,
        timestampMs: Date.parse(turn.createdAt) || Date.now(),
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens,
        reasoningTokens: u.reasoningTokens,
        cachedReadTokens: u.cachedReadTokens,
        costUsd: u.costUsd,
      });
    }
  }
  return out;
}

export function buildUsageAnalytics(options: {
  turnsByTrack: Record<string, HarnessTurn[]>;
  localUsage?: LocalUsagePayload | null;
  range: UsageRange;
  providerFilter: "all" | AcpAgentId;
  nowMs?: number;
}): UsageAnalyticsReport {
  const { turnsByTrack, localUsage, range, providerFilter } = options;
  const nowMs = options.nowMs ?? Date.now();
  const cutoffMs = nowMs - RANGE_MS[range];

  const buckets = buildTimeBuckets(range, nowMs);
  const bucketStepMs = range === "24h" ? 3600_000 : 86_400_000;

  const diskRecords = localUsage?.records ?? [];
  const providersCoveredByDisk = new Set<AcpAgentId>(diskRecords.map((r) => r.agentId));
  const mergedRecords = [...diskRecords, ...turnsToRecords(turnsByTrack, providersCoveredByDisk)];

  let totalCostUsd = 0;
  let processedTokens = 0;
  let cachedInputTokens = 0;
  let uncachedInputTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let otherOutputTokens = 0;
  let cacheSavingsUsd = 0;
  let inputUsd = 0;
  let cacheReadUsd = 0;
  let outputUsd = 0;
  let totalEvents = 0;

  const matchingSessionKeys = new Set<string>();
  const providerSessions = new Map<AcpAgentId, Set<string>>();
  const providerStats = new Map<AcpAgentId, { tokens: number; costUsd: number }>();
  const modelMap = new Map<
    string,
    { agentId: AcpAgentId; model: string; costUsd: number; tokens: number }
  >();

  for (const r of mergedRecords) {
    if (providerFilter !== "all" && r.agentId !== providerFilter) continue;
    if (r.timestampMs < cutoffMs) continue;

    // OpenCode and Claude report uncached input separately from cache_read_tokens.
    // OpenAI-style providers (Copilot, Codex, etc.) include cache_read_tokens inside input_tokens.
    const inputIncludesCache = r.agentId !== "opencode" && r.agentId !== "claude";
    const uncachedIn = inputIncludesCache
      ? Math.max(0, r.inputTokens - r.cachedReadTokens)
      : Math.max(0, r.inputTokens);
    // Codex counts reasoning as a subset of output, including in disk rollouts.
    const visibleOutput = r.agentId === "codex"
      ? Math.max(0, r.outputTokens - r.reasoningTokens) : r.outputTokens;
    const turnProcessed = uncachedIn + r.cachedReadTokens + visibleOutput + r.reasoningTokens;
    if (turnProcessed <= 0) continue;

    totalEvents += 1;
    const sessionKey = `${r.agentId}:${r.sessionId}`;
    matchingSessionKeys.add(sessionKey);

    totalCostUsd += r.costUsd;
    processedTokens += turnProcessed;
    cachedInputTokens += r.cachedReadTokens;
    uncachedInputTokens += uncachedIn;
    outputTokens += visibleOutput + r.reasoningTokens;
    thinkingTokens += r.reasoningTokens;
    otherOutputTokens += visibleOutput;

    const split = estimateCostSplit({ ...r, outputTokens: visibleOutput });
    inputUsd += split.inputUsd;
    cacheReadUsd += split.cacheReadUsd;
    outputUsd += split.outputUsd;
    cacheSavingsUsd += split.cacheSavingsUsd;

    if (!providerSessions.has(r.agentId)) providerSessions.set(r.agentId, new Set());
    providerSessions.get(r.agentId)!.add(r.sessionId);

    const prevP = providerStats.get(r.agentId) ?? { tokens: 0, costUsd: 0 };
    prevP.tokens += turnProcessed;
    prevP.costUsd += r.costUsd;
    providerStats.set(r.agentId, prevP);

    const modelName = r.model || ACP_AGENTS[r.agentId].command;
    const modelKey = `${r.agentId}::${modelName}`;
    const prevM = modelMap.get(modelKey) ?? {
      agentId: r.agentId,
      model: modelName,
      costUsd: 0,
      tokens: 0,
    };
    prevM.costUsd += r.costUsd;
    prevM.tokens += turnProcessed;
    modelMap.set(modelKey, prevM);

    if (buckets.length > 0) {
      const firstStart = buckets[0].startMs;
      const idx = Math.floor((r.timestampMs - firstStart) / bucketStepMs);
      const clamped = Math.max(0, Math.min(buckets.length - 1, idx));
      const b = buckets[clamped];
      b.totalCostUsd += r.costUsd;
      b.totalTokens += turnProcessed;
      b.byProviderCost[r.agentId] = (b.byProviderCost[r.agentId] ?? 0) + r.costUsd;
      b.byProviderTokens[r.agentId] = (b.byProviderTokens[r.agentId] ?? 0) + turnProcessed;
    }
  }

  const byProvider: ProviderUsageRow[] = Array.from(providerStats.entries())
    .map(([agentId, st]) => ({
      agentId,
      sessions: providerSessions.get(agentId)?.size ?? 0,
      tokens: st.tokens,
      costUsd: st.costUsd,
      costSharePct: totalCostUsd > 0 ? (st.costUsd / totalCostUsd) * 100 : 0,
      tokenSharePct: processedTokens > 0 ? (st.tokens / processedTokens) * 100 : 0,
      color: PROVIDER_CHART_COLORS[agentId],
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);

  const byModel: ModelBreakdownRow[] = Array.from(modelMap.entries())
    .map(([key, m]) => ({
      key,
      agentId: m.agentId,
      model: m.model,
      costUsd: m.costUsd,
      tokens: m.tokens,
      costSharePct: totalCostUsd > 0 ? (m.costUsd / totalCostUsd) * 100 : 0,
      tokenSharePct: processedTokens > 0 ? (m.tokens / processedTokens) * 100 : 0,
      color: PROVIDER_CHART_COLORS[m.agentId],
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);

  // Limits tab is strictly for subscription / quota-backed providers only.
  // Active-track context window already lives in the top header and sidebar footer.
  const quotaByProvider = new Map<AcpAgentId, LiveProviderQuota>();
  for (const q of localUsage?.quotas ?? []) {
    quotaByProvider.set(q.agentId, q);
  }

  const limits: ProviderLimitGroup[] = ACP_AGENT_IDS.filter((id) => {
    if (providerFilter !== "all" && id !== providerFilter) return false;
    return quotaByProvider.has(id);
  }).flatMap((agentId): ProviderLimitGroup[] => {
    const liveQuota = quotaByProvider.get(agentId);
    if (!liveQuota) return [];
    if (liveQuota.status === "ok" && liveQuota.bars.length > 0) {
      return [
        {
          agentId,
          status: "ok",
          bars: liveQuota.bars,
        },
      ];
    }
    if (liveQuota.status === "auth_required") {
      return [
        {
          agentId,
          status: "auth_required",
          message: liveQuota.message,
          bars: [],
        },
      ];
    }
    return [];
  });

  return {
    range,
    providerFilter,
    totalSessions: matchingSessionKeys.size,
    totalEvents,
    totalCostUsd,
    processedTokens,
    cachedInputTokens,
    uncachedInputTokens,
    outputTokens,
    thinkingTokens,
    otherOutputTokens,
    cacheSavingsUsd,
    costByType: { inputUsd, cacheReadUsd, outputUsd },
    byProvider,
    buckets,
    byModel,
    limits,
  };
}

export function turnUsageLabel(usage:UsageSnapshot) {
  const {inputTokens,outputTokens,cachedReadTokens,contextUsed,totalTokens,estimated}=usage;
  const context=formatTokens(contextUsed || totalTokens);
  if(!inputTokens && !outputTokens && !cachedReadTokens) return context+" context";
  // Some providers include cache reads in their prompt count.
  const inclusive = cachedReadTokens > 0 && totalTokens === inputTokens + outputTokens && inputTokens >= cachedReadTokens;
  const fresh = inclusive ? inputTokens - cachedReadTokens : inputTokens;
  return `${estimated?"~":""}${formatTokens(fresh)} new · ${formatTokens(cachedReadTokens)} cached · ${formatTokens(outputTokens)} out · ${context} context`;
}
