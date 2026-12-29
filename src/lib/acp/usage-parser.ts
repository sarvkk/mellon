import type { UsageSnapshot } from "./protocol";

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function parseAcpUsagePayload(
  raw: Record<string, unknown>,
  agentId?: string,
): Partial<UsageSnapshot> | null {
  const usage = (
    typeof raw.usage === "object" && raw.usage ? raw.usage : raw
  ) as Record<string, unknown>;
  const costObj =
    typeof raw.cost === "object" && raw.cost
      ? (raw.cost as Record<string, unknown>)
      : typeof usage.cost === "object" && usage.cost
        ? (usage.cost as Record<string, unknown>)
        : undefined;

  const reportedInput = num(usage.inputTokens) ?? num(usage.input_tokens) ?? num(usage.promptTokens);
  const outputTokens =
    num(usage.outputTokens) ?? num(usage.output_tokens) ?? num(usage.completionTokens);
  const reasoningTokens =
    num(usage.thoughtTokens) ?? num(usage.reasoningTokens) ?? num(usage.reasoning_tokens);
  const cachedReadTokens =
    num(usage.cachedReadTokens) ?? num(usage.cacheReadTokens) ?? num(usage.cached_read_tokens);
  const totalTokens = num(usage.totalTokens) ?? num(usage.total_tokens);
  // codex-acp splits cache hits out of input. Older versions can report
  // inclusive input, so use the total to distinguish the two formats.
  const cached = (cachedReadTokens ?? 0) + (num(usage.cachedWriteTokens) ?? 0);
  const inputTokens = agentId === "codex" && reportedInput !== undefined &&
    totalTokens === reportedInput + cached + (outputTokens ?? 0)
    ? reportedInput + cached : reportedInput;
  const contextUsed = num(raw.used) ?? num(usage.used) ?? totalTokens;
  const contextLimit =
    num(raw.size) ?? num(usage.size) ?? num(raw.limit) ?? num(usage.contextWindow);
  const costUsd =
    num(costObj?.amount) ??
    num(raw.costUsd) ??
    (typeof raw.cost === "number" ? raw.cost : undefined) ??
    (typeof usage.cost === "number" ? usage.cost : undefined);
  const currency = typeof costObj?.currency === "string" ? costObj.currency : undefined;

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined &&
    contextUsed === undefined &&
    contextLimit === undefined &&
    costUsd === undefined
  ) {
    return null;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(cachedReadTokens !== undefined ? { cachedReadTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(contextUsed !== undefined ? { contextUsed } : {}),
    ...(contextLimit !== undefined ? { contextLimit } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(currency ? { currency } : {}),
    estimated: false,
  };
}
