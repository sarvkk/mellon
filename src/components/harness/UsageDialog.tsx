"use client";

import * as React from "react";
import { RefreshCw, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type HarnessTurn,
  type UsageSnapshot,
} from "@/lib/acp/protocol";
import {
  PROVIDER_CHART_COLORS,
  buildUsageAnalytics,
  formatCompactTokens,
  formatUsd,
  type TimeBucket,
  type UsageRange,
} from "@/lib/acp/usage-analytics";
import type { LocalUsagePayload } from "@/lib/acp/usage-store";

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

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function TokenAreaChart({
  buckets,
  providers,
}: {
  buckets: TimeBucket[];
  providers: AcpAgentId[];
}) {
  const width = 560;
  const height = 190;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const seriesIds: AcpAgentId[] = providers.length > 0 ? providers : ["agy"];
  const rawMax = Math.max(
    ...buckets.flatMap((b) => seriesIds.map((id) => b.byProviderTokens[id] ?? 0)),
    0,
  );
  const yMax = rawMax > 0 ? rawMax * 1.15 : 1000;
  const ticks = [0, yMax / 3, (yMax * 2) / 3, yMax];

  const xAt = (i: number) =>
    buckets.length <= 1 ? padL : padL + (i / (buckets.length - 1)) * plotW;
  const yAt = (v: number) => padT + plotH - (v / yMax) * plotH;

  const labelStep = Math.max(1, Math.floor(buckets.length / 4));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-[190px] w-full overflow-visible">
      <defs>
        {seriesIds.map((id) => (
          <linearGradient key={id} id={`usage-grad-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PROVIDER_CHART_COLORS[id]} stopOpacity="0.28" />
            <stop offset="100%" stopColor={PROVIDER_CHART_COLORS[id]} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>

      {ticks.map((t, i) => {
        const y = yAt(t);
        return (
          <g key={i}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="var(--border)"
              strokeWidth="1"
              strokeOpacity={i === 0 ? 0.9 : 0.45}
            />
            <text
              x={padL - 8}
              y={y + 3.5}
              textAnchor="end"
              fill="var(--fg-muted)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {formatCompactTokens(t)}
            </text>
          </g>
        );
      })}

      {seriesIds.map((id) => {
        const pts = buckets.map((b, i) => ({
          x: xAt(i),
          y: yAt(b.byProviderTokens[id] ?? 0),
        }));
        const linePath = buildSmoothPath(pts);
        const areaPath =
          pts.length > 0
            ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
            : "";
        return (
          <g key={id}>
            {rawMax > 0 && <path d={areaPath} fill={`url(#usage-grad-${id})`} />}
            <path
              d={linePath}
              fill="none"
              stroke={PROVIDER_CHART_COLORS[id]}
              strokeWidth="1.75"
              strokeLinejoin="round"
            />
          </g>
        );
      })}

      {buckets.map((b, i) => {
        if (i % labelStep !== 0 && i !== buckets.length - 1) return null;
        return (
          <text
            key={b.key}
            x={xAt(i)}
            y={height - 4}
            textAnchor={i === 0 ? "start" : i === buckets.length - 1 ? "end" : "middle"}
            fill="var(--fg-muted)"
            fontSize="10"
            fontFamily="var(--font-mono)"
          >
            {b.label}
          </text>
        );
      })}
    </svg>
  );
}

const RANGES: { id: UsageRange; label: string }[] = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "90d", label: "90d" },
];

export function UsageDialog({
  open,
  onOpenChange,
  turnsByTrack,
  activeTrackId,
  agentStatuses,
  onRefresh,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  turnsByTrack: Record<string, HarnessTurn[]>;
  activeTrackId: string;
  agentStatuses: AcpBinaryStatus[];
  onRefresh: () => void;
}) {
  const [range, setRange] = React.useState<UsageRange>("30d");
  const [providerFilter, setProviderFilter] = React.useState<"all" | AcpAgentId>("all");
  const [breakdownView, setBreakdownView] = React.useState<"model" | "hour">("model");
  const [localUsage, setLocalUsage] = React.useState<LocalUsagePayload | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/acp/usage?range=${range}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setLocalUsage(data as LocalUsagePayload);
      })
      .catch(() => {
        // fall back to in-app track turns
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, range, reloadNonce]);

  const report = React.useMemo(
    () =>
      buildUsageAnalytics({
        turnsByTrack: open ? turnsByTrack : {},
        activeTrackId,
        agentStatuses,
        localUsage: open ? localUsage : null,
        range,
        providerFilter,
      }),
    [open, turnsByTrack, activeTrackId, agentStatuses, localUsage, range, providerFilter],
  );

  const activeProviders = report.byProvider.map((p) => p.agentId);

  const tokBarTotal =
    report.uncachedInputTokens +
    report.cachedInputTokens +
    report.thinkingTokens +
    report.otherOutputTokens;
  const tokInPct = tokBarTotal > 0 ? (report.uncachedInputTokens / tokBarTotal) * 100 : 25;
  const tokCachePct = tokBarTotal > 0 ? (report.cachedInputTokens / tokBarTotal) * 100 : 50;
  const tokThinkPct = tokBarTotal > 0 ? (report.thinkingTokens / tokBarTotal) * 100 : 12;
  const tokOutPct = tokBarTotal > 0 ? (report.otherOutputTokens / tokBarTotal) * 100 : 13;

  const nonZeroBuckets = React.useMemo(
    () =>
      report.buckets
        .filter((b) => b.totalTokens > 0)
        .slice()
        .reverse(),
    [report.buckets],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[84vh] w-[94vw] max-w-[1000px] flex-col gap-0 overflow-hidden border-line bg-canvas p-0 text-ink sm:max-w-[1000px]"
      >
        <DialogTitle className="sr-only">Token and model usage</DialogTitle>
        <DialogDescription className="sr-only">
          Inspect processed, cached input, uncached input, and output tokens across providers and models.
        </DialogDescription>

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel px-5 py-3">
          <div className="flex items-center gap-2 text-[13px]">
            <span className="font-medium text-dim">Tokens</span>
            <span className="text-dim/50">/</span>
            <select
              aria-label="Filter by provider"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value as "all" | AcpAgentId)}
              className="rounded bg-transparent px-1 py-0.5 font-medium text-ink outline-none transition-colors hover:bg-panel-2"
            >
              <option value="all">All providers</option>
              {ACP_AGENT_IDS.map((id) => (
                <option key={id} value={id}>
                  {ACP_AGENTS[id].shortLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5 text-[11px]">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  className={cn(
                    "rounded px-2 py-0.5 font-mono transition-colors",
                    range === r.id ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                onRefresh();
                setReloadNonce((n) => n + 1);
              }}
              title="Refresh usage"
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close usage dialog"
              className="rounded-md p-1.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-[900px] space-y-6">
            {/* Exact token summary row */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-line bg-panel px-4 py-3.5">
                <p className="text-[11.5px] text-dim">Processed tokens</p>
                <p className="mt-1 font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                  {formatCompactTokens(report.processedTokens)}
                </p>
                <p className="mt-1.5 text-[11px] text-dim">
                  {report.totalSessions} session{report.totalSessions === 1 ? "" : "s"} ·{" "}
                  {report.totalEvents} call{report.totalEvents === 1 ? "" : "s"}
                </p>
              </div>

              <div className="rounded-lg border border-line bg-panel px-4 py-3.5">
                <p className="text-[11.5px] text-dim">Cached input</p>
                <p className="mt-1 font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                  {formatCompactTokens(report.cachedInputTokens)}
                </p>
                <p className="mt-1.5 text-[11px] text-dim">
                  {report.processedTokens > 0
                    ? `${((report.cachedInputTokens / report.processedTokens) * 100).toFixed(1)}% of total`
                    : "0.0% of total"}
                </p>
              </div>

              <div className="rounded-lg border border-line bg-panel px-4 py-3.5">
                <p className="text-[11.5px] text-dim">Uncached input</p>
                <p className="mt-1 font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                  {formatCompactTokens(report.uncachedInputTokens)}
                </p>
                <p className="mt-1.5 text-[11px] text-dim">
                  {report.processedTokens > 0
                    ? `${((report.uncachedInputTokens / report.processedTokens) * 100).toFixed(1)}% of total`
                    : "0.0% of total"}
                </p>
              </div>

              <div className="rounded-lg border border-line bg-panel px-4 py-3.5">
                <p className="text-[11.5px] text-dim">Output</p>
                <p className="mt-1 font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                  {formatCompactTokens(report.outputTokens)}
                </p>
                <p className="mt-1.5 text-[11px] text-dim">
                  {report.thinkingTokens > 0
                    ? `${formatCompactTokens(report.thinkingTokens)} thinking`
                    : `${formatCompactTokens(report.otherOutputTokens)} completion`}
                </p>
              </div>
            </section>

            {/* Chart + providers */}
            <section className="grid gap-4 lg:grid-cols-[1fr_240px]">
              <div className="rounded-lg border border-line bg-panel p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-ink">Tokens over time</span>
                  <span className="font-mono text-[10.5px] text-dim">Last {range}</span>
                </div>
                <TokenAreaChart buckets={report.buckets} providers={activeProviders} />
              </div>

              <div className="rounded-lg border border-line bg-panel p-4">
                <h3 className="mb-3 text-xs font-medium text-ink">By provider</h3>
                {report.byProvider.length === 0 ? (
                  <p className="text-xs text-dim">No token usage recorded for this range.</p>
                ) : (
                  <div className="space-y-3">
                    {report.byProvider.map((p) => (
                      <button
                        key={p.agentId}
                        type="button"
                        onClick={() =>
                          setProviderFilter((cur) => (cur === p.agentId ? "all" : p.agentId))
                        }
                        className="block w-full text-left transition-opacity hover:opacity-85"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-2 font-medium text-ink">
                            <span
                              aria-hidden
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: p.color }}
                            />
                            {ACP_AGENTS[p.agentId].shortLabel}
                          </span>
                          <span className="font-mono tabular-nums text-ink">
                            {formatCompactTokens(p.tokens)}
                          </span>
                        </div>
                        <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-panel-2">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(3, Math.min(100, p.tokenSharePct))}%`,
                              backgroundColor: p.color,
                            }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-dim">
                          <span>
                            {p.sessions} session{p.sessions === 1 ? "" : "s"}
                          </span>
                          <span>{p.tokenSharePct.toFixed(1)}%</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Segmented token composition bar */}
            <section className="space-y-2 rounded-lg border border-line bg-panel p-4">
              <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-panel-2">
                <div className="h-full bg-dim/70" style={{ width: `${tokInPct}%` }} />
                <div className="h-full bg-dim/35" style={{ width: `${tokCachePct}%` }} />
                <div className="h-full bg-brand/80" style={{ width: `${tokThinkPct}%` }} />
                <div className="h-full bg-ink/85" style={{ width: `${tokOutPct}%` }} />
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 font-mono text-[11px] text-dim">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-dim/70" />
                  Uncached input{" "}
                  <span className="text-ink">{formatCompactTokens(report.uncachedInputTokens)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-dim/35" />
                  Cached input{" "}
                  <span className="text-ink">{formatCompactTokens(report.cachedInputTokens)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-brand/80" />
                  Thinking{" "}
                  <span className="text-ink">{formatCompactTokens(report.thinkingTokens)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-ink/85" />
                  Completion{" "}
                  <span className="text-ink">{formatCompactTokens(report.otherOutputTokens)}</span>
                </span>
              </div>
            </section>

            {/* Model / Hour breakdown table */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-ink">Breakdown</h3>
                <div className="inline-flex items-center rounded-md border border-line bg-panel p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setBreakdownView("model")}
                    className={cn(
                      "rounded px-2 py-0.5 transition-colors",
                      breakdownView === "model"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    Model
                  </button>
                  <button
                    type="button"
                    onClick={() => setBreakdownView("hour")}
                    className={cn(
                      "rounded px-2 py-0.5 transition-colors",
                      breakdownView === "hour"
                        ? "bg-panel-2 font-medium text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {range === "24h" ? "Hour" : "Day"}
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-line bg-panel">
                <div className="grid grid-cols-[28px_1fr_80px_96px] gap-2 border-b border-line px-3.5 py-2 text-[11px] text-dim">
                  <span>#</span>
                  <span>
                    {breakdownView === "model" ? "Model" : range === "24h" ? "Hour" : "Day"}
                  </span>
                  <span className="text-right">Share</span>
                  <span className="text-right">Tokens</span>
                </div>

                {breakdownView === "model" ? (
                  report.byModel.length === 0 ? (
                    <p className="px-3.5 py-4 text-xs text-dim">No model usage recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-line">
                      {report.byModel.map((row, i) => (
                        <div
                          key={row.key}
                          className="grid grid-cols-[28px_1fr_80px_96px] items-center gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-mono text-dim">{i + 1}</span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <AgentAvatar agentId={row.agentId} size="xs" />
                              <span className="truncate font-mono text-[12px] text-ink">
                                {row.model}
                              </span>
                            </div>
                            <div className="mt-1 h-[2px] w-full max-w-[260px] overflow-hidden rounded-full bg-panel-2">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(4, Math.min(100, row.tokenSharePct))}%`,
                                  backgroundColor: row.color,
                                }}
                              />
                            </div>
                          </div>
                          <span className="text-right font-mono tabular-nums text-dim">
                            {row.tokenSharePct.toFixed(1)}%
                          </span>
                          <span className="text-right font-mono tabular-nums text-ink">
                            {formatCompactTokens(row.tokens)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                ) : nonZeroBuckets.length === 0 ? (
                  <p className="px-3.5 py-4 text-xs text-dim">No activity in this range.</p>
                ) : (
                  <div className="divide-y divide-line">
                    {nonZeroBuckets.map((b, i) => {
                      const share =
                        report.processedTokens > 0
                          ? (b.totalTokens / report.processedTokens) * 100
                          : 0;
                      return (
                        <div
                          key={b.key}
                          className="grid grid-cols-[28px_1fr_80px_96px] items-center gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-mono text-dim">{i + 1}</span>
                          <span className="font-mono text-[12px] text-ink">{b.label}</span>
                          <span className="text-right font-mono tabular-nums text-dim">
                            {share.toFixed(1)}%
                          </span>
                          <span className="text-right font-mono tabular-nums text-ink">
                            {formatCompactTokens(b.totalTokens)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
