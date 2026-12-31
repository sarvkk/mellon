import type { LiveQuotaBar } from "./usage-store";

const RATE_LIMIT_OR_QUOTA_RE =
  /\b429\b|\brate[\s-]?limit(?:ed|ing|s)?\b|\bquota\b|\busage\s+limit\b|\btoo\s+many\s+requests\b|\bcredits?\s+(?:exhausted|depleted|exceeded)\b|\b(?:out\s+of|insufficient)\s+credits?\b|\blimit\s+reached\b|\bcapacity\b/i;

export function isRateLimitOrQuotaError(error?: string): boolean {
  if (typeof error !== "string") return false;
  const trimmed = error.trim();
  if (!trimmed) return false;
  return RATE_LIMIT_OR_QUOTA_RE.test(trimmed);
}

export function quotaWindows(bars: LiveQuotaBar[], now: number) {
  return bars.flatMap(({ id, label, leftPct, resetsAtMs }) => {
    if (!resetsAtMs || resetsAtMs <= now || !Number.isFinite(leftPct)) return [];
    const minutes = Math.ceil((resetsAtMs - now) / 60_000);
    const hours = Math.floor(minutes / 60);
    const reset = hours >= 24
      ? `${Math.floor(hours / 24)}d ${hours % 24}h`
      : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
    return [{ id, label: label.replace(/ (session )?window$/, ""), leftPct, reset, low: leftPct <= 10 }];
  });
}
