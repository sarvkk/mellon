import {
  DEFAULT_MODELS_BY_AGENT,
  type AcpAgentId,
  type AcpConfigOptionValue,
} from "./protocol";

/**
 * Short, consistent model label for headers and toolbars. Provider/route
 * prefixes ("tokenrouter/deepseek/…", "OpenCode API / …") and catalog
 * qualifiers ("(OpenRouter)") are dropped — the full id stays in the picker.
 */
export function formatModelLabel(
  agentId: AcpAgentId,
  value?: string | null,
  options?: AcpConfigOptionValue[],
): string {
  if (!value) return "";
  const option =
    options?.find((o) => o.value === value) ??
    DEFAULT_MODELS_BY_AGENT[agentId]?.find((o) => o.value === value);
  const name = option?.name?.trim();
  if (name && !name.includes("/")) {
    const cleaned = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (cleaned) return cleaned;
  }
  const segments = value.trim().split(/\s*\/\s*/).filter(Boolean);
  return segments[segments.length - 1] ?? value;
}
