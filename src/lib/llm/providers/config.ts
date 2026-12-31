import { MELLON_STUDY_BASE_INSTRUCTIONS } from "../../acp/tutor-context";
import type { AcpConfigOptionValue, LearningMode } from "@/lib/acp/protocol";
import type {
  HttpProviderConfig,
  HttpProviderId,
  HttpProviderPreset,
  HttpTurnHistoryItem,
} from "./types";

export const HTTP_PROVIDER_PRESETS: HttpProviderPreset[] = [
  {
    id: "ollama",
    target: "local",
    label: "Ollama (local)",
    standard: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    defaultModel: "llama3.2",
    hint: "Native Ollama /api/chat & /api/tags (auto-discovers installed models)",
  },
  {
    id: "llamacpp",
    target: "local",
    label: "llama.cpp server",
    standard: "openai-compatible",
    baseUrl: "http://127.0.0.1:8080/v1",
    defaultModel: "default",
    hint: "llama-server --port 8080 (OpenAI-compatible /v1/chat/completions)",
  },
  {
    id: "lmstudio",
    target: "local",
    label: "LM Studio",
    standard: "openai-compatible",
    baseUrl: "http://127.0.0.1:1234/v1",
    defaultModel: "local-model",
    hint: "LM Studio local server (OpenAI-compatible /v1)",
  },
  {
    id: "custom-local",
    target: "local",
    label: "Custom local server",
    standard: "openai-compatible",
    baseUrl: "http://127.0.0.1:8000/v1",
    defaultModel: "local-model",
    hint: "vLLM, tabbyAPI, Jan, or any local OpenAI/Ollama/Anthropic endpoint",
  },
  {
    id: "openrouter",
    target: "api",
    label: "OpenRouter",
    standard: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4",
    requiresKey: true,
    hint: "Multi-provider gateway via OpenAI-compatible API (OPENROUTER_API_KEY)",
  },
  {
    id: "openai",
    target: "api",
    label: "OpenAI API",
    standard: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1",
    requiresKey: true,
    hint: "OpenAI Chat Completions API (OPENAI_API_KEY)",
  },
  {
    id: "anthropic",
    target: "api",
    label: "Anthropic API",
    standard: "anthropic",
    baseUrl: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-4-20250514",
    requiresKey: true,
    hint: "Anthropic Messages API /v1/messages (ANTHROPIC_API_KEY)",
  },
  {
    id: "custom-api",
    target: "api",
    label: "Custom API endpoint",
    standard: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    requiresKey: true,
    hint: "Groq, Together, DeepSeek, Fireworks, or any custom endpoint",
  },
];

export const DEFAULT_HTTP_PROVIDERS: Record<HttpProviderId, HttpProviderConfig> = {
  local: {
    preset: "ollama",
    label: "Ollama (local)",
    standard: "ollama",
    baseUrl: "http://127.0.0.1:11434",
    customModel: "",
  },
  api: {
    preset: "openrouter",
    label: "OpenRouter",
    standard: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    customModel: "",
  },
};

export const HTTP_PROVIDERS_STORAGE_KEY = "mellon-http-providers:v1";

/** Persistable provider config with API keys removed. */
export function stripProviderApiKeys(
  providers: Record<HttpProviderId, HttpProviderConfig>,
): Record<HttpProviderId, HttpProviderConfig> {
  const { apiKey: _localKey, ...local } = providers.local;
  const { apiKey: _apiKey, ...api } = providers.api;
  return { local, api };
}

export function isHttpAgentId(id: string): id is HttpProviderId {
  return id === "local" || id === "api";
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function validateProviderBaseUrl(
  providerId: HttpProviderId,
  rawUrl: string,
): { ok: true; baseUrl: string; parsed: URL } | { ok: false; error: string } {
  const normalized = normalizeBaseUrl(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: `Invalid provider base URL: "${rawUrl}"` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Provider base URL must use http:// or https://." };
  }
  if (providerId === "local" && !LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
    return {
      ok: false,
      error: "Local provider base URL must point to localhost / 127.0.0.1 / [::1].",
    };
  }
  return { ok: true, baseUrl: normalized, parsed };
}

export function resolveEnvApiKey(config: HttpProviderConfig): string {
  if (config.apiKey?.trim()) return config.apiKey.trim();
  let hostname = "";
  try {
    hostname = new URL(normalizeBaseUrl(config.baseUrl)).hostname.toLowerCase();
  } catch {
    return "";
  }
  // Only auto-attach host environment API keys to their official endpoints so
  // a custom baseUrl can never exfiltrate server environment secrets.
  if (hostname === "openrouter.ai") {
    return process.env.OPENROUTER_API_KEY || process.env.MELLON_API_KEY || "";
  }
  if (hostname === "api.anthropic.com") {
    return process.env.ANTHROPIC_API_KEY || process.env.MELLON_API_KEY || "";
  }
  if (hostname === "api.openai.com") {
    return process.env.OPENAI_API_KEY || process.env.MELLON_API_KEY || "";
  }
  return "";
}

export function buildStudySystemPrompt(
  learningMode: LearningMode,
  projectContext?: string,
  extraSystemPrompt?: string,
): string {
  const core = MELLON_STUDY_BASE_INSTRUCTIONS;
  let base: string;
  switch (learningMode) {
    case "plan":
      base = `${core} Build a dependency-ordered 3–6 milestone roadmap where each milestone names the core invariant, one active friction task, a gate (definition of done), and a transfer hook.`;
      break;
    case "feynman":
      base = `${core} Run a Feynman teach-back: ask the learner to explain in plain words, then probe jargon masking, causal gaps, and boundary failures one seam at a time instead of rewriting their explanation.`;
      break;
    case "quiz":
      base = `${core} Run an active-recall & transfer drill one question at a time across four tiers: Predict & Explain, Spot the Flaw, Near Transfer, and Far Transfer. Ask for confidence calibration occasionally and verify reasoning. For multiple-choice questions, finish with Choices: on its own line followed by 2–6 plain options, one per line numbered 1. through 6. Wait for the learner to choose before evaluating. Ask for reasoning before awarding transfer credit.`;
      break;
    case "code":
      base = `${core} Teach through minimal runnable snippets (5–20 lines). Prefer having the learner predict behavior, diagnose a subtle flaw, or fill in the key invariant using a \`// TODO(human): <hint>\` (or \`# TODO(human): <hint>\` in Python) marker (Mellon renders these as inline editable fill-in blocks) before showing the full fix. For standalone Python or JS/TS coding drills and live-coding exercises, default to emitting an interactive \`\`\`mellon-lab\`\`\` JSON block (\`{ "title", "language": "python" | "javascript", "starterCode", "harnessCode", "invariants", "hints": ["nudge 1", "nudge 2", "nudge 3"], "noHints": false }\`) so the learner can code and run checks inline without leaving Mellon: put only the stub + \`TODO(human)\` in \`starterCode\` (never the solution), include 2–3 short escalating \`hints\` (never full code) and set \`"noHints": true\` when the learner explicitly asked for no hints (Mellon keeps hints locked until 3 failed tries as a safety net), use stdlib/NumPy in Python \`harnessCode\` setting \`results = [{ "name", "passed", "detail" }]\`, and fall back to local files + shell/\`pytest\` only for multi-file repo tasks or packages outside the isolated runner (such as PyTorch/CUDA).`;
      break;
    case "crucible":
      base = `${core} Run a Crucible day-zero adversarial reinvention: use blind mode when the mechanism is unnamed or zero-black-box mode when named (banning unpaid abstractions). Publish a concise, falsifiable survival spec (primitives, budgets/invariants, adversary powers) and call for v0. Never declare a hypothetical v0 safe or "passed every invariant on the first try" without first executing or walking through at least one concrete adversarial failure trace, proxy-exploitation attack, or boundary counterexample. Explicitly distinguish hypothetical design analysis from executed checks, and never claim a mitigation (such as a KL/drift constraint) guarantees or blocks exploitation when it only bounds deviation. On each vN, hit a load-bearing conceptual flaw with a minimal inline kill trace (or a throwaway /tmp script only for runnable code or non-obvious numeric rules) and return a 3-part failure autopsy (Survived, Kill trace, Broken invariant) without hinting the fix. Unmask canonical names and design deltas only after vK survives a concrete challenge or on explicit forfeit. When helpful for intuition, you may emit a self-contained HTML/SVG/JS widget in a \`\`\`mellon-sim\`\`\` fence or a sandboxed JS/Python referee in a \`\`\`mellon-lab\`\`\` JSON fence (\`language: "javascript" | "python"\`, with optional \`hints\` and \`noHints: true\` when hints are withheld until multiple failed attempts).`;
      break;
    default:
      base = `${core} Teach toward the original goal. For ordinary conceptual questions answer directly without tools or project exploration. For short checks, lead with the answer and keep it to a few sentences. If the learner only repeats an example, acknowledge briefly and stay on topic. Do not infer a new subject from example words. Start with a concrete example and define jargon as needed. Keep the roadmap internal unless asked for it. Teach a connected mechanism with a worked example when needed. After a correct answer, explain the next useful idea in the same turn without requesting acknowledgement. Avoid turning the lesson into a series of quizzes. State when a rule applies, including timing and exceptions. Connect each prerequisite back to the goal. Ask at most one question when a prediction, explanation or new application would reveal understanding. A turn may end without a question. Accept sound reasoning and advance, even if phrased tentatively. Never re-ask a solved check in different words. If stuck, offer a cue, a smaller example, a worked step, then an explanation as needed. Target actual misconceptions. Distinguish repeating an example from applying the idea independently.`;
      break;
  }
  const parts = [base];
  if (extraSystemPrompt?.trim()) parts.push(extraSystemPrompt.trim());
  if (projectContext?.trim()) parts.push(projectContext.trim());
  return parts.join("\n\n");
}

export function withCustomModel(
  models: AcpConfigOptionValue[],
  customModel?: string,
): AcpConfigOptionValue[] {
  const value = customModel?.trim();
  if (!value || models.some((model) => model.value === value)) return models;
  return [{ value, name: value, description: "Custom model" }, ...models];
}

export function historyToChatMessages(
  history: HttpTurnHistoryItem[],
): Array<{ role: "user" | "assistant"; content: string }> {
  return history.flatMap((turn) => [
    { role: "user" as const, content: turn.prompt },
    ...(turn.answer ? [{ role: "assistant" as const, content: turn.answer }] : []),
  ]);
}
