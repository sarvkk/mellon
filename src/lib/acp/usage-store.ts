import { getMellonHome } from "../backup";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveAcpBinary } from "./binaries";
import type { AcpAgentId } from "./protocol";

const execFileAsync = promisify(execFile);

export interface LocalUsageRecord {
  id: string;
  agentId: AcpAgentId;
  sessionId: string;
  model: string;
  timestampMs: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedReadTokens: number;
  costUsd: number;
}

export interface LiveQuotaBar {
  id: string;
  label: string;
  leftPct: number;
  pacePct?: number;
  resetLabel?: string;
  detail?: string;
}

export interface LiveProviderQuota {
  agentId: AcpAgentId;
  status: "ok" | "auth_required" | "unavailable";
  message?: string;
  bars: LiveQuotaBar[];
}

export interface LocalUsagePayload {
  version?: number;
  records: LocalUsageRecord[];
  quotas: LiveProviderQuota[];
  fetchedAt: number;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

async function querySqliteJson<T>(dbPath: string, sql: string): Promise<T[]> {
  if (!fs.existsSync(dbPath)) return [];
  try {
    const { stdout } = await execFileAsync("sqlite3", ["-readonly", "-json", dbPath, sql], {
      timeout: 5000,
      maxBuffer: 10 * 1024 * 1024,
    });
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    return JSON.parse(trimmed) as T[];
  } catch {
    try {
      const script = [
        "import sqlite3, json, sys",
        "con = sqlite3.connect(f'file:{sys.argv[1]}?mode=ro', uri=True)",
        "con.row_factory = sqlite3.Row",
        "rows = [dict(r) for r in con.execute(sys.argv[2])]",
        "print(json.dumps(rows))",
      ].join("; ");
      const { stdout } = await execFileAsync("python3", ["-c", script, dbPath, sql], {
        timeout: 6000,
        maxBuffer: 10 * 1024 * 1024,
      });
      const trimmed = stdout.trim();
      if (!trimmed) return [];
      return JSON.parse(trimmed) as T[];
    } catch {
      return [];
    }
  }
}

function formatResetDuration(resetAt?: string | number): string | undefined {
  if (!resetAt) return undefined;
  let targetMs: number;
  if (typeof resetAt === "number") {
    // Handle Unix seconds vs milliseconds
    targetMs = resetAt < 1e12 ? resetAt * 1000 : resetAt;
  } else {
    targetMs = Date.parse(resetAt);
  }
  if (!Number.isFinite(targetMs)) return undefined;
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return "reset";
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

async function readOpenCodeRecords(cutoffMs: number): Promise<LocalUsageRecord[]> {
  const dbPath = path.join(os.homedir(), ".local", "share", "opencode", "opencode.db");
  if (!fs.existsSync(dbPath)) return [];

  type OcRow = {
    id: string;
    model: string | null;
    cost: number | null;
    tokens_input: number | null;
    tokens_output: number | null;
    tokens_reasoning: number | null;
    tokens_cache_read: number | null;
    time_created: number | null;
    time_updated: number | null;
  };

  const sql = (table: string) =>
    `SELECT id, model, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, time_created, time_updated ` +
    `FROM ${table} ` +
    `WHERE COALESCE(time_updated, time_created, 0) >= ${Math.floor(cutoffMs)} ` +
    `AND (COALESCE(tokens_input, 0) + COALESCE(tokens_output, 0) + COALESCE(tokens_reasoning, 0) + COALESCE(tokens_cache_read, 0)) > 0 ` +
    `ORDER BY COALESCE(time_updated, time_created, 0) DESC LIMIT 2000;`;

  const [v2Rows, v1Rows] = await Promise.all([
    querySqliteJson<OcRow>(dbPath, sql("session_v2")),
    querySqliteJson<OcRow>(dbPath, sql("session")),
  ]);

  const seen = new Set<string>();
  const records: LocalUsageRecord[] = [];
  for (const row of [...v2Rows, ...v1Rows]) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);

    let modelName = "opencode";
    if (row.model) {
      try {
        const parsed = JSON.parse(row.model) as { id?: string; providerID?: string };
        if (parsed.id) {
          modelName = parsed.providerID ? `${parsed.providerID}/${parsed.id}` : parsed.id;
        }
      } catch {
        modelName = row.model;
      }
    }

    records.push({
      id: `oc:${row.id}`,
      agentId: "opencode",
      sessionId: row.id,
      model: modelName,
      timestampMs: Number(row.time_updated || row.time_created || Date.now()),
      inputTokens: Number(row.tokens_input || 0),
      outputTokens: Number(row.tokens_output || 0),
      reasoningTokens: Number(row.tokens_reasoning || 0),
      cachedReadTokens: Number(row.tokens_cache_read || 0),
      costUsd: Number(row.cost || 0),
    });
  }

  return records;
}

async function readCopilotRecordsAndQuota(
  cutoffMs: number,
): Promise<{ records: LocalUsageRecord[]; quota: LiveProviderQuota | null }> {
  const dbPath = path.join(os.homedir(), ".copilot", "session-store.db");
  if (!fs.existsSync(dbPath)) return { records: [], quota: null };

  type CpRow = {
    id: number;
    session_id: string;
    model: string | null;
    copilot_usage_model: string | null;
    input_tokens: number | null;
    output_tokens: number | null;
    cache_read_tokens: number | null;
    reasoning_tokens: number | null;
    request_multiplier: number | null;
    created_at: string | null;
  };

  type CpMonthAgg = {
    events: number | null;
    requests: number | null;
    tokens: number | null;
  };

  const now = new Date();
  const monthStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const nextMonthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const cutoffIso = new Date(cutoffMs).toISOString();

  const eventsSql =
    `SELECT id, session_id, model, copilot_usage_model, input_tokens, output_tokens, cache_read_tokens, reasoning_tokens, request_multiplier, created_at ` +
    `FROM assistant_usage_events ` +
    `WHERE created_at >= '${cutoffIso.replace(/'/g, "''")}' ` +
    `ORDER BY id DESC LIMIT 4000;`;

  const monthSql =
    `SELECT COUNT(*) AS events, ` +
    `SUM(COALESCE(request_multiplier, 1)) AS requests, ` +
    `SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0) + COALESCE(cache_read_tokens, 0) + COALESCE(reasoning_tokens, 0)) AS tokens ` +
    `FROM assistant_usage_events ` +
    `WHERE created_at >= '${monthStartIso.replace(/'/g, "''")}';`;

  const [rows, monthRows] = await Promise.all([
    querySqliteJson<CpRow>(dbPath, eventsSql),
    querySqliteJson<CpMonthAgg>(dbPath, monthSql),
  ]);

  const records: LocalUsageRecord[] = rows
    .filter(
      (r) =>
        Number(r.input_tokens || 0) +
          Number(r.output_tokens || 0) +
          Number(r.cache_read_tokens || 0) +
          Number(r.reasoning_tokens || 0) >
        0,
    )
    .map((r) => ({
      id: `cp:${r.id}`,
      agentId: "copilot" as const,
      sessionId: r.session_id || `cp-${r.id}`,
      model: r.model || r.copilot_usage_model || "copilot",
      timestampMs: r.created_at ? Date.parse(r.created_at) || Date.now() : Date.now(),
      inputTokens: Number(r.input_tokens || 0),
      outputTokens: Number(r.output_tokens || 0),
      reasoningTokens: Number(r.reasoning_tokens || 0),
      cachedReadTokens: Number(r.cache_read_tokens || 0),
      costUsd: 0,
    }));

  const monthAgg = monthRows[0];
  const monthlyReqs = Number(monthAgg?.requests || 0);
  const monthlyTokens = Number(monthAgg?.tokens || 0);
  const monthlyEvents = Number(monthAgg?.events || 0);

  if (monthlyEvents === 0) {
    return { records, quota: null };
  }

  // Standard GitHub Copilot monthly premium request tiers: 300 (Pro) / 1500 (Pro+).
  const tierAllowance = monthlyReqs > 300 ? 1500 : 300;
  const tierLabel = monthlyReqs > 300 ? "Pro+ 1,500" : "Pro 300";
  const leftPct = Math.max(0, Math.min(100, Math.round((1 - monthlyReqs / tierAllowance) * 100)));

  const quota: LiveProviderQuota = {
    agentId: "copilot",
    status: "ok",
    bars: [
      {
        id: "copilot-monthly-requests",
        label: "Monthly requests",
        leftPct,
        resetLabel: formatResetDuration(nextMonthStartMs),
        detail: `${Math.round(monthlyReqs)} premium reqs (${monthlyEvents} calls · ${formatCompact(monthlyTokens)} tok) this month vs ${tierLabel} tier`,
      },
    ],
  };

  return { records, quota };
}

function collectJsonlFiles(dir: string, out: string[], maxDepth = 4): void {
  if (maxDepth < 0 || !fs.existsSync(dir)) return;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsonlFiles(full, out, maxDepth - 1);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      out.push(full);
    }
  }
}

async function readCodexRecordsAndQuota(
  cutoffMs: number,
): Promise<{ records: LocalUsageRecord[]; quota: LiveProviderQuota | null }> {
  const files: string[] = [];
  const homes = new Set([
    process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
    path.join(getMellonHome(), "agent-homes", "codex-study"),
  ]);
  for (const home of homes) collectJsonlFiles(path.join(home, "sessions"), files, 4);

  const fileStats = files
    .map((file) => {
      try {
        return { file, mtimeMs: fs.statSync(file).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { file: string; mtimeMs: number } => x !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const records: LocalUsageRecord[] = [];
  let latestRateLimits: {
    timestampMs: number;
    primary?: { used_percent?: number; window_minutes?: number; resets_at?: number };
    secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number };
  } | null = null;

  for (const { file, mtimeMs } of fileStats.slice(0, 60)) {
    const withinRange = mtimeMs >= cutoffMs;
    // Always inspect the newest few files for latest rate_limits even if outside a 24h range
    if (!withinRange && latestRateLimits) continue;

    let content = "";
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }

    const sessionId = path.basename(file, ".jsonl");
    let sessionModel = "codex";
    let lastTotalIn = 0;
    let lastTotalOut = 0;
    let lastTotalReason = 0;
    let lastTotalCached = 0;
    let idx = 0;

    for (const line of content.split("\n")) {
      if (!line.includes("token_count") && !line.includes("turn_context")) continue;
      try {
        const obj = JSON.parse(line) as {
          timestamp?: string;
          type?: string;
          payload?: {
            type?: string;
            model?: string;
            info?: {
              total_token_usage?: {
                input_tokens?: number;
                cached_input_tokens?: number;
                output_tokens?: number;
                reasoning_output_tokens?: number;
              };
              last_token_usage?: {
                input_tokens?: number;
                cached_input_tokens?: number;
                output_tokens?: number;
                reasoning_output_tokens?: number;
              };
            } | null;
            rate_limits?: {
              primary?: { used_percent?: number; window_minutes?: number; resets_at?: number };
              secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number };
            } | null;
          };
        };

        if (obj.type === "turn_context" && obj.payload?.model) {
          sessionModel = obj.payload.model;
          continue;
        }
        if (obj.payload?.type !== "token_count") continue;

        const ts = obj.timestamp ? Date.parse(obj.timestamp) || mtimeMs : mtimeMs;
        const rl = obj.payload.rate_limits;
        if (rl && (rl.primary || rl.secondary)) {
          if (!latestRateLimits || ts >= latestRateLimits.timestampMs) {
            latestRateLimits = {
              timestampMs: ts,
              primary: rl.primary,
              secondary: rl.secondary,
            };
          }
        }

        if (withinRange && ts >= cutoffMs && obj.payload.info) {
          const total = obj.payload.info.total_token_usage;
          const last = obj.payload.info.last_token_usage;
          let inTok = 0;
          let outTok = 0;
          let reasonTok = 0;
          let cachedTok = 0;
          if (last) {
            inTok = Number(last.input_tokens || 0);
            outTok = Number(last.output_tokens || 0);
            reasonTok = Number(last.reasoning_output_tokens || 0);
            cachedTok = Number(last.cached_input_tokens || 0);
          } else if (total) {
            const curIn = Number(total.input_tokens || 0);
            const curOut = Number(total.output_tokens || 0);
            const curReason = Number(total.reasoning_output_tokens || 0);
            const curCached = Number(total.cached_input_tokens || 0);
            inTok = Math.max(0, curIn - lastTotalIn);
            outTok = Math.max(0, curOut - lastTotalOut);
            reasonTok = Math.max(0, curReason - lastTotalReason);
            cachedTok = Math.max(0, curCached - lastTotalCached);
            lastTotalIn = curIn;
            lastTotalOut = curOut;
            lastTotalReason = curReason;
            lastTotalCached = curCached;
          }
          if (inTok + outTok + reasonTok + cachedTok > 0) {
            records.push({
              id: `cx:${sessionId}:${idx++}`,
              agentId: "codex",
              sessionId,
              model: sessionModel,
              timestampMs: ts,
              inputTokens: inTok,
              outputTokens: outTok,
              reasoningTokens: reasonTok,
              cachedReadTokens: cachedTok,
              costUsd: 0,
            });
          }
        }
      } catch {
        // ignore malformed jsonl line
      }
    }
  }

  let quota: LiveProviderQuota | null = null;
  if (latestRateLimits) {
    const bars: LiveQuotaBar[] = [];
    const nowSec = Date.now() / 1000;
    if (typeof latestRateLimits.primary?.used_percent === "number") {
      const expired =
        typeof latestRateLimits.primary.resets_at === "number" &&
        latestRateLimits.primary.resets_at <= nowSec;
      const used = expired ? 0 : latestRateLimits.primary.used_percent;
      const mins = latestRateLimits.primary.window_minutes ?? 300;
      const hrs = Math.round(mins / 60);
      bars.push({
        id: "codex-primary",
        label: `${hrs}h session window`,
        leftPct: Math.max(0, Math.min(100, Math.round(100 - used))),
        resetLabel: expired ? "reset" : formatResetDuration(latestRateLimits.primary.resets_at),
        detail: expired
          ? "Window has reset since last recorded Codex turn"
          : `${used.toFixed(0)}% used (from Codex session telemetry)`,
      });
    }
    if (typeof latestRateLimits.secondary?.used_percent === "number") {
      const expired =
        typeof latestRateLimits.secondary.resets_at === "number" &&
        latestRateLimits.secondary.resets_at <= nowSec;
      const used = expired ? 0 : latestRateLimits.secondary.used_percent;
      bars.push({
        id: "codex-secondary",
        label: "Weekly window",
        leftPct: Math.max(0, Math.min(100, Math.round(100 - used))),
        resetLabel: expired ? "reset" : formatResetDuration(latestRateLimits.secondary.resets_at),
        detail: expired
          ? "Weekly window has reset since last recorded Codex turn"
          : `${used.toFixed(0)}% used (from Codex session telemetry)`,
      });
    }
    if (bars.length > 0) {
      quota = { agentId: "codex", status: "ok", bars };
    }
  }

  return { records, quota };
}

async function readClaudeRecords(cutoffMs: number): Promise<LocalUsageRecord[]> {
  const projectsDir = path.join(os.homedir(), ".claude", "projects");
  if (!fs.existsSync(projectsDir)) return [];

  const records: LocalUsageRecord[] = [];
  let projectDirs: string[] = [];
  try {
    projectDirs = fs.readdirSync(projectsDir);
  } catch {
    return [];
  }

  for (const dir of projectDirs.slice(0, 40)) {
    const fullDir = path.join(projectsDir, dir);
    let files: string[] = [];
    try {
      files = fs.readdirSync(fullDir).filter((f) => f.endsWith(".jsonl"));
    } catch {
      continue;
    }

    for (const file of files) {
      const fullPath = path.join(fullDir, file);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.mtimeMs < cutoffMs) continue;

      let content = "";
      try {
        content = fs.readFileSync(fullPath, "utf8");
      } catch {
        continue;
      }

      const sessionId = file.replace(/\.jsonl$/, "");
      let idx = 0;
      for (const line of content.split("\n")) {
        if (!line.includes('"usage"')) continue;
        try {
          const obj = JSON.parse(line) as {
            timestamp?: string;
            message?: {
              model?: string;
              usage?: {
                input_tokens?: number;
                output_tokens?: number;
                cache_read_input_tokens?: number;
              };
            };
          };
          const u = obj.message?.usage;
          if (!u) continue;
          const ts = obj.timestamp ? Date.parse(obj.timestamp) : stat.mtimeMs;
          if (!ts || ts < cutoffMs) continue;
          const inputTokens = Number(u.input_tokens || 0);
          const outputTokens = Number(u.output_tokens || 0);
          const cachedReadTokens = Number(u.cache_read_input_tokens || 0);
          if (inputTokens + outputTokens + cachedReadTokens <= 0) continue;
          records.push({
            id: `cl:${sessionId}:${idx++}`,
            agentId: "claude",
            sessionId,
            model: obj.message?.model || "claude",
            timestampMs: ts,
            inputTokens,
            outputTokens,
            reasoningTokens: 0,
            cachedReadTokens,
            costUsd: 0,
          });
        } catch {
          // ignore malformed line
        }
      }
    }
  }

  return records;
}

async function readOpenRouterQuota(): Promise<LiveProviderQuota | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        usage?: number;
        limit?: number | null;
        limit_remaining?: number | null;
        is_free_tier?: boolean;
      };
    };
    const d = json.data;
    if (!d) return null;
    const usage = Number(d.usage ?? 0);
    const limit = typeof d.limit === "number" && d.limit > 0 ? d.limit : null;
    const remaining =
      typeof d.limit_remaining === "number"
        ? d.limit_remaining
        : limit !== null
          ? Math.max(0, limit - usage)
          : null;
    const leftPct =
      limit !== null && remaining !== null
        ? Math.max(0, Math.min(100, Math.round((remaining / limit) * 100)))
        : 100;

    return {
      agentId: "api",
      status: "ok",
      bars: [
        {
          id: "openrouter-key",
          label: "OpenRouter credits",
          leftPct,
          detail:
            limit !== null
              ? `$${usage.toFixed(4)} used of $${limit.toFixed(2)} limit ($${(remaining ?? 0).toFixed(4)} remaining)`
              : `$${usage.toFixed(4)} used (no hard key limit set)`,
        },
      ],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readAntigravityQuota(): Promise<LiveProviderQuota> {
  const resolved = await resolveAcpBinary("agy");
  if (!resolved.installed) {
    return {
      agentId: "agy",
      status: "unavailable",
      message: "Antigravity CLI is not installed.",
      bars: [],
    };
  }

  try {
    const { stdout, stderr } = await execFileAsync(resolved.bin, ["usage", "--json"], {
      timeout: 8000,
      windowsHide: true,
    });
    const combined = `${stdout}\n${stderr}`.trim();
    if (/please sign in|authentication required|not logged in/i.test(combined)) {
      return {
        agentId: "agy",
        status: "auth_required",
        message:
          "Your standalone `agy` CLI is not signed in yet. Run `agy` in your terminal to sign in, then click Refresh to load your live Session and Weekly Antigravity limits.",
        bars: [],
      };
    }
    const parsed = JSON.parse(stdout.trim()) as Record<string, unknown>;
    const rawItems = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.quotas)
        ? parsed.quotas
        : Array.isArray(parsed.limits)
          ? parsed.limits
          : Array.isArray(parsed.buckets)
            ? parsed.buckets
            : Array.isArray(parsed.windows)
              ? parsed.windows
              : [];

    const bars: LiveQuotaBar[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i] as Record<string, unknown>;
      const label = String(item.label || item.name || item.title || item.bucket || `Quota ${i + 1}`);
      const remainingFraction =
        typeof item.remainingFraction === "number"
          ? item.remainingFraction * 100
          : typeof item.remaining_fraction === "number"
            ? item.remaining_fraction * 100
            : typeof item.leftPct === "number"
              ? item.leftPct
              : typeof item.remainingPercent === "number"
                ? item.remainingPercent
                : typeof item.remaining_percent === "number"
                  ? item.remaining_percent
                  : typeof item.usedPercent === "number"
                    ? 100 - item.usedPercent
                    : typeof item.used_percent === "number"
                      ? 100 - item.used_percent
                      : undefined;
      if (remainingFraction === undefined) continue;
      bars.push({
        id: `agy-quota-${i}`,
        label,
        leftPct: Math.max(0, Math.min(100, Math.round(remainingFraction))),
        pacePct:
          typeof item.pacePct === "number"
            ? item.pacePct
            : typeof item.expectedRemainingPercent === "number"
              ? item.expectedRemainingPercent
              : undefined,
        resetLabel: formatResetDuration(
          (item.resetTime || item.reset_time || item.resetAt || item.resetsAt) as
            | string
            | number
            | undefined,
        ),
      });
    }

    return {
      agentId: "agy",
      status: bars.length > 0 ? "ok" : "unavailable",
      message: bars.length === 0 ? "No quota buckets returned by `agy usage --json`." : undefined,
      bars,
    };
  } catch (err) {
    const execErr = err as { message?: string; stdout?: string; stderr?: string };
    const combined = `${execErr.stdout ?? ""}\n${execErr.stderr ?? ""}\n${execErr.message ?? ""}`;
    if (/please sign in|sign in|auth|login/i.test(combined)) {
      return {
        agentId: "agy",
        status: "auth_required",
        message:
          "Your standalone `agy` CLI is not signed in yet. Run `agy` in your terminal to sign in, then click Refresh to load your live Session and Weekly Antigravity limits.",
        bars: [],
      };
    }
    return {
      agentId: "agy",
      status: "unavailable",
      message: "Could not read Antigravity quota (`agy usage --json`).",
      bars: [],
    };
  }
}

export async function collectLocalUsage(rangeDays: number): Promise<LocalUsagePayload> {
  const cutoffMs = Date.now() - Math.max(1, rangeDays) * 24 * 60 * 60 * 1000;
  const [ocRecords, cpResult, cxResult, clRecords, agyQuota, orQuota] = await Promise.all([
    readOpenCodeRecords(cutoffMs),
    readCopilotRecordsAndQuota(cutoffMs),
    readCodexRecordsAndQuota(cutoffMs),
    readClaudeRecords(cutoffMs),
    readAntigravityQuota(),
    readOpenRouterQuota(),
  ]);

  const quotas: LiveProviderQuota[] = [agyQuota];
  if (cpResult.quota) quotas.push(cpResult.quota);
  if (cxResult.quota) quotas.push(cxResult.quota);
  if (orQuota) quotas.push(orQuota);

  return {
    version: 1,
    records: [...ocRecords, ...cpResult.records, ...cxResult.records, ...clRecords].sort(
      (a, b) => b.timestampMs - a.timestampMs,
    ),
    quotas,
    fetchedAt: Date.now(),
  };
}
