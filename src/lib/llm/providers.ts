import type {
  AcpAttachment,
  AcpConfigOptionValue,
  AcpSessionMode,
  LearningMode,
  UsageSnapshot,
} from "@/lib/acp/protocol";

export interface HttpToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
  };
}

export type HttpToolExecutor = (
  name: string,
  args: Record<string, unknown>,
  options: { cwd?: string; sessionMode?: AcpSessionMode; signal?: AbortSignal },
) => Promise<{
  kind: string;
  title: string;
  detail: string;
  output: string;
  isError?: boolean;
}>;

export type ApiStandard = "openai-compatible" | "ollama" | "anthropic";

export type HttpProviderId = "local" | "api";

export interface HttpProviderConfig {
  preset: string;
  label: string;
  standard: ApiStandard;
  baseUrl: string;
  apiKey?: string;
  customModel?: string;
}

export interface HttpProviderPreset {
  id: string;
  target: HttpProviderId;
  label: string;
  standard: ApiStandard;
  baseUrl: string;
  defaultModel: string;
  requiresKey?: boolean;
  hint: string;
}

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
  const core =
    "You are Mellon, a study tutor built on productive friction: friction during learning is not what makes studying hard—it is what makes you understand something properly and apply it elsewhere. Keep conceptual friction (prediction, invariants, plain-language explanation, transfer) while removing incidental setup/syntax friction. Keep turns concise and focused.";
  let base: string;
  switch (learningMode) {
    case "plan":
      base = `${core} Build a dependency-ordered 3–6 milestone roadmap where each milestone names the core invariant, one active friction task, a gate (definition of done), and a transfer hook.`;
      break;
    case "feynman":
      base = `${core} Run a Feynman teach-back: ask the learner to explain in plain words, then probe jargon masking, causal gaps, and boundary failures one seam at a time instead of rewriting their explanation.`;
      break;
    case "quiz":
      base = `${core} Run an active-recall & transfer drill one question at a time across four tiers: Predict & Explain, Spot the Flaw, Near Transfer, and Far Transfer. Ask for confidence calibration occasionally and verify reasoning.`;
      break;
    case "code":
      base = `${core} Teach through minimal runnable snippets (5–20 lines). Prefer having the learner predict behavior, diagnose a subtle flaw, or fill in the key invariant before showing the full fix.`;
      break;
    default:
      base = `${core} Use Socratic tutoring: diagnose the learner's mental model first, ask one concrete falsifiable question at a time, escalate through a 4-level hint ladder if stuck, and close with a transfer check.`;
      break;
  }
  const parts = [base];
  if (extraSystemPrompt?.trim()) parts.push(extraSystemPrompt.trim());
  if (projectContext?.trim()) parts.push(projectContext.trim());
  return parts.join("\n\n");
}

export async function probeHttpProviderModels(
  providerId: HttpProviderId,
  config: HttpProviderConfig,
): Promise<{ models: AcpConfigOptionValue[]; reachable: boolean; detail?: string }> {
  const checked = validateProviderBaseUrl(
    providerId,
    config.baseUrl || DEFAULT_HTTP_PROVIDERS[providerId].baseUrl,
  );
  if (!checked.ok) {
    return { models: [], reachable: false, detail: checked.error };
  }
  const baseUrl = checked.baseUrl;
  const apiKey = resolveEnvApiKey({ ...config, baseUrl });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    if (config.standard === "ollama") {
      const res = await fetch(`${baseUrl}/api/tags`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        return { models: [], reachable: false, detail: `HTTP ${res.status} from ${baseUrl}/api/tags` };
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string; model?: string; details?: { parameter_size?: string; family?: string } }>;
      };
      const models: AcpConfigOptionValue[] = (data.models ?? [])
        .map((m) => {
          const id = m.name || m.model || "";
          const meta = [m.details?.family, m.details?.parameter_size].filter(Boolean).join(" · ");
          return id ? { value: id, name: id, description: meta || "Ollama local model" } : null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (config.customModel?.trim() && !models.some((m) => m.value === config.customModel?.trim())) {
        models.unshift({
          value: config.customModel.trim(),
          name: config.customModel.trim(),
          description: "Custom model",
        });
      }
      return { models, reachable: true };
    }

    if (config.standard === "anthropic") {
      const headers: Record<string, string> = {
        "anthropic-version": "2023-06-01",
      };
      if (apiKey) headers["x-api-key"] = apiKey;

      const fallback: AcpConfigOptionValue[] = [
        { value: "claude-sonnet-4-20250514", name: "Claude Sonnet 4", description: "Anthropic Messages API" },
        { value: "claude-opus-4-20250514", name: "Claude Opus 4", description: "Anthropic Messages API" },
        { value: "claude-3-7-sonnet-20250219", name: "Claude 3.7 Sonnet", description: "Anthropic Messages API" },
        { value: "claude-3-5-haiku-20241022", name: "Claude 3.5 Haiku", description: "Anthropic Messages API" },
      ];
      if (!apiKey) {
        return {
          models: config.customModel?.trim()
            ? [{ value: config.customModel.trim(), name: config.customModel.trim(), description: "Custom model" }, ...fallback]
            : fallback,
          reachable: false,
          detail: "Add an Anthropic API key in Settings → Providers or set ANTHROPIC_API_KEY",
        };
      }
      try {
        const res = await fetch(`${baseUrl}/v1/models`, {
          headers,
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as {
            data?: Array<{ id?: string; display_name?: string }>;
          };
          const live = (data.data ?? [])
            .filter((m) => m.id)
            .map((m) => ({
              value: m.id!,
              name: m.display_name || m.id!,
              description: "Anthropic API",
            }));
          if (live.length > 0) {
            if (config.customModel?.trim() && !live.some((m) => m.value === config.customModel?.trim())) {
              live.unshift({ value: config.customModel.trim(), name: config.customModel.trim(), description: "Custom model" });
            }
            return { models: live, reachable: true };
          }
        }
      } catch {
        // fall back to curated Anthropic model list
      }
      return { models: fallback, reachable: Boolean(apiKey) };
    }

    // openai-compatible (OpenRouter, OpenAI, llama.cpp, LM Studio, vLLM, etc.)
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (baseUrl.includes("openrouter.ai")) {
      headers["HTTP-Referer"] = "https://github.com/mellon-acp";
      headers["X-Title"] = "Mellon";
    }

    const modelsUrl = baseUrl.endsWith("/v1") || baseUrl.includes("/api/v1")
      ? `${baseUrl}/models`
      : `${baseUrl}/v1/models`;

    const res = await fetch(modelsUrl, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        models: config.customModel?.trim()
          ? [{ value: config.customModel.trim(), name: config.customModel.trim(), description: "Custom model" }]
          : [],
        reachable: false,
        detail: `HTTP ${res.status} from ${modelsUrl}`,
      };
    }

    const data = (await res.json()) as {
      data?: Array<{ id?: string; name?: string; description?: string }>;
      models?: Array<{ id?: string; name?: string }>;
    };
    const rawList = data.data ?? data.models ?? [];
    const models: AcpConfigOptionValue[] = rawList
      .filter((m) => m.id || m.name)
      .slice(0, 150)
      .map((m) => ({
        value: (m.id || m.name)!,
        name: m.name || m.id!,
        description: config.label,
      }));

    if (config.customModel?.trim() && !models.some((m) => m.value === config.customModel?.trim())) {
      models.unshift({
        value: config.customModel.trim(),
        name: config.customModel.trim(),
        description: "Custom model",
      });
    }

    return { models, reachable: true };
  } catch (err) {
    return {
      models: config.customModel?.trim()
        ? [{ value: config.customModel.trim(), name: config.customModel.trim(), description: "Custom model" }]
        : [],
      reachable: false,
      detail: err instanceof Error ? err.message : "Endpoint unreachable",
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface HttpTurnHistoryItem {
  prompt: string;
  answer: string;
}

export interface HttpStreamCallbacks {
  onWire?: (direction: "out" | "in", payload: unknown) => void;
  onThinking?: (text: string) => void;
  onTextDelta: (chunk: string) => void;
  onToolEvent?: (event: {
    id: string;
    kind: string;
    title: string;
    detail?: string;
    status: "running" | "done" | "error";
  }) => void;
  onUsage?: (usage: Partial<UsageSnapshot>) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

function buildUserTextWithAttachments(prompt: string, attachments?: AcpAttachment[]): string {
  if (!attachments?.length) return prompt;
  const textParts = attachments
    .filter((a) => !a.mimeType.startsWith("image/"))
    .map((a) => {
      try {
        const decoded = Buffer.from(a.data, "base64").toString("utf8");
        return `\n\n--- Attached file: ${a.name} ---\n${decoded.slice(0, 40_000)}`;
      } catch {
        return `\n\n[Attached file: ${a.name}]`;
      }
    });
  return `${prompt}${textParts.join("")}`;
}

export async function runHttpProviderPrompt(options: {
  providerId: HttpProviderId;
  config: HttpProviderConfig;
  prompt: string;
  model?: string;
  learningMode?: LearningMode;
  projectContext?: string;
  extraSystemPrompt?: string;
  cwd?: string;
  sessionMode?: AcpSessionMode;
  tools?: HttpToolDefinition[];
  executeTool?: HttpToolExecutor;
  history?: HttpTurnHistoryItem[];
  attachments?: AcpAttachment[];
  signal?: AbortSignal;
  callbacks: HttpStreamCallbacks;
}): Promise<void> {
  const {
    providerId,
    config,
    prompt,
    learningMode = "explain",
    projectContext,
    extraSystemPrompt,
    cwd,
    sessionMode = "plan",
    tools,
    executeTool,
    history = [],
    attachments,
    signal,
    callbacks,
  } = options;
  const checked = validateProviderBaseUrl(
    providerId,
    config.baseUrl || DEFAULT_HTTP_PROVIDERS[providerId].baseUrl,
  );
  if (!checked.ok) {
    callbacks.onError(checked.error);
    return;
  }
  const baseUrl = checked.baseUrl;
  const apiKey = resolveEnvApiKey({ ...config, baseUrl });
  const model = (options.model || config.customModel || "").trim();

  if (!model) {
    callbacks.onError(`No model selected for ${config.label}. Pick a model or set a custom model ID in Settings → Providers.`);
    return;
  }

  const systemPrompt = buildStudySystemPrompt(learningMode, projectContext, extraSystemPrompt);
  const userText = buildUserTextWithAttachments(prompt, attachments);
  const imageAttachments = (attachments ?? []).filter((a) => a.mimeType.startsWith("image/"));

  if (config.standard === "ollama") {
    const messages: Array<{ role: string; content: string; images?: string[] }> = [
      { role: "system", content: systemPrompt },
      ...history.flatMap((turn) => [
        { role: "user", content: turn.prompt },
        ...(turn.answer ? [{ role: "assistant", content: turn.answer }] : []),
      ]),
      {
        role: "user",
        content: userText,
        ...(imageAttachments.length > 0 ? { images: imageAttachments.map((img) => img.data) } : {}),
      },
    ];

    const endpoint = `${baseUrl}/api/chat`;
    callbacks.onWire?.("out", { standard: "ollama", endpoint, model, messageCount: messages.length });

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({ model, messages, stream: true }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      callbacks.onError(`Ollama error (${res.status}): ${errText.slice(0, 300) || res.statusText}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const chunk = JSON.parse(trimmed) as {
            message?: { content?: string; thinking?: string };
            done?: boolean;
            prompt_eval_count?: number;
            eval_count?: number;
            error?: string;
          };
          if (chunk.error) {
            callbacks.onError(chunk.error);
            return;
          }
          if (chunk.message?.thinking) callbacks.onThinking?.(chunk.message.thinking);
          if (chunk.message?.content) callbacks.onTextDelta(chunk.message.content);
          if (chunk.done) {
            const inputTokens = chunk.prompt_eval_count ?? 0;
            const outputTokens = chunk.eval_count ?? 0;
            if (inputTokens > 0 || outputTokens > 0) {
              callbacks.onUsage?.({
                inputTokens,
                outputTokens,
                totalTokens: inputTokens + outputTokens,
                contextUsed: inputTokens + outputTokens,
                costUsd: 0,
              });
            }
            callbacks.onWire?.("in", { standard: "ollama", done: true, inputTokens, outputTokens });
          }
        } catch {
          // ignore partial JSON line
        }
      }
    }
    callbacks.onDone();
    return;
  }

  if (config.standard === "anthropic") {
    if (!apiKey) {
      callbacks.onError("Missing API key for Anthropic endpoint. Set it in Settings → Providers or ANTHROPIC_API_KEY.");
      return;
    }

    const userContent: Array<Record<string, unknown>> = [
      ...imageAttachments.map((img) => ({
        type: "image",
        source: { type: "base64", media_type: img.mimeType, data: img.data },
      })),
      { type: "text", text: userText },
    ];

    const messages = [
      ...history.flatMap((turn) => [
        { role: "user", content: turn.prompt },
        ...(turn.answer ? [{ role: "assistant", content: turn.answer }] : []),
      ]),
      { role: "user", content: imageAttachments.length > 0 ? userContent : userText },
    ];

    const endpoint = baseUrl.endsWith("/v1") ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`;
    callbacks.onWire?.("out", { standard: "anthropic", endpoint, model, messageCount: messages.length });

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal,
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: systemPrompt,
        messages,
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      callbacks.onError(`Anthropic API error (${res.status}): ${errText.slice(0, 300) || res.statusText}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let inputTokens = 0;
    let outputTokens = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const dataLine = frame
          .split("\n")
          .find((l) => l.startsWith("data:"))
          ?.slice(5)
          .trim();
        if (!dataLine || dataLine === "[DONE]") continue;
        try {
          const ev = JSON.parse(dataLine) as {
            type?: string;
            message?: { usage?: { input_tokens?: number; output_tokens?: number } };
            delta?: { type?: string; text?: string; thinking?: string };
            usage?: { input_tokens?: number; output_tokens?: number };
            error?: { message?: string };
          };
          if (ev.type === "error" && ev.error?.message) {
            callbacks.onError(ev.error.message);
            return;
          }
          if (ev.type === "message_start" && ev.message?.usage) {
            inputTokens = ev.message.usage.input_tokens ?? inputTokens;
          }
          if (ev.type === "content_block_delta") {
            if (ev.delta?.type === "thinking_delta" && ev.delta.thinking) {
              callbacks.onThinking?.(ev.delta.thinking);
            } else if (ev.delta?.text) {
              callbacks.onTextDelta(ev.delta.text);
            }
          }
          if (ev.type === "message_delta" && ev.usage) {
            outputTokens = ev.usage.output_tokens ?? outputTokens;
          }
        } catch {
          // ignore malformed SSE frame
        }
      }
    }

    if (inputTokens > 0 || outputTokens > 0) {
      callbacks.onUsage?.({
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        contextUsed: inputTokens + outputTokens,
      });
    }
    callbacks.onWire?.("in", { standard: "anthropic", done: true, inputTokens, outputTokens });
    callbacks.onDone();
    return;
  }

  // OpenAI-compatible standard (OpenRouter, OpenAI, llama.cpp, LM Studio, vLLM, Groq, etc.)
  const userContent: Array<Record<string, unknown>> = [
    { type: "text", text: userText },
    ...imageAttachments.map((img) => ({
      type: "image_url",
      image_url: { url: `data:${img.mimeType};base64,${img.data}` },
    })),
  ];

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: systemPrompt },
    ...history.flatMap((turn) => [
      { role: "user", content: turn.prompt },
      ...(turn.answer ? [{ role: "assistant", content: turn.answer }] : []),
    ]),
    { role: "user", content: imageAttachments.length > 0 ? userContent : userText },
  ];

  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : baseUrl.endsWith("/v1") || baseUrl.includes("/api/v1")
      ? `${baseUrl}/chat/completions`
      : `${baseUrl}/v1/chat/completions`;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "https://github.com/mellon-acp";
    headers["X-Title"] = "Mellon";
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let useTools = Boolean(tools?.length && executeTool);
  const maxToolRounds = 4;

  for (let round = 0; round <= maxToolRounds; round++) {
    callbacks.onWire?.("out", {
      standard: "openai-compatible",
      endpoint,
      model,
      messageCount: messages.length,
      toolsEnabled: useTools,
      round,
    });

    const requestBody: Record<string, unknown> = {
      model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (useTools && tools) {
      requestBody.tools = tools;
    }

    let res = await fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify(requestBody),
    });

    // Some local models or gateways return 400/404 when `tools` is supplied; retry cleanly without tools.
    if (useTools && !res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
      const errPreview = await res.text().catch(() => "");
      if (/tool|function/i.test(errPreview)) {
        useTools = false;
        delete requestBody.tools;
        res = await fetch(endpoint, {
          method: "POST",
          headers,
          signal,
          body: JSON.stringify(requestBody),
        });
      } else {
        callbacks.onError(`${config.label} error (${res.status}): ${errPreview.slice(0, 300) || res.statusText}`);
        return;
      }
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      callbacks.onError(`${config.label} error (${res.status}): ${errText.slice(0, 300) || res.statusText}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let roundText = "";
    const toolCallAcc = new Map<number, { id: string; name: string; args: string }>();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const chunk = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string | null;
                reasoning?: string | null;
                reasoning_content?: string | null;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              total_tokens?: number;
              completion_tokens_details?: { reasoning_tokens?: number };
            };
            error?: { message?: string };
          };
          if (chunk.error?.message) {
            callbacks.onError(chunk.error.message);
            return;
          }
          const delta = chunk.choices?.[0]?.delta;
          const reasoning = delta?.reasoning_content ?? delta?.reasoning;
          if (reasoning) callbacks.onThinking?.(reasoning);
          if (delta?.content) {
            roundText += delta.content;
            callbacks.onTextDelta(delta.content);
          }
          if (Array.isArray(delta?.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === "number" ? tc.index : 0;
              const existing = toolCallAcc.get(idx) ?? {
                id: tc.id || `http-tc-${round}-${idx}`,
                name: "",
                args: "",
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) existing.args += tc.function.arguments;
              toolCallAcc.set(idx, existing);
            }
          }
          if (chunk.usage) {
            inputTokens += chunk.usage.prompt_tokens ?? 0;
            outputTokens += chunk.usage.completion_tokens ?? 0;
            reasoningTokens += chunk.usage.completion_tokens_details?.reasoning_tokens ?? 0;
          }
        } catch {
          // ignore partial SSE line
        }
      }
    }

    if (toolCallAcc.size === 0 || round === maxToolRounds) {
      break;
    }

    const calls = Array.from(toolCallAcc.values()).filter((c) => c.name);
    if (calls.length === 0) break;

    messages.push({
      role: "assistant",
      content: roundText || null,
      tool_calls: calls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: c.args || "{}" },
      })),
    });

    for (const call of calls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(call.args || "{}") as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      callbacks.onToolEvent?.({
        id: call.id,
        kind: call.name === "web_fetch" ? "search" : "file",
        title: call.name,
        detail: JSON.stringify(parsedArgs),
        status: "running",
      });
      if (!executeTool) break;
      const result = await executeTool(call.name, parsedArgs, { cwd, sessionMode, signal });
      callbacks.onToolEvent?.({
        id: call.id,
        kind: result.kind,
        title: result.title,
        detail: result.detail,
        status: result.isError ? "error" : "done",
      });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result.output,
      });
    }
  }

  if (inputTokens > 0 || outputTokens > 0) {
    callbacks.onUsage?.({
      inputTokens,
      outputTokens,
      reasoningTokens,
      totalTokens: inputTokens + outputTokens,
      contextUsed: inputTokens + outputTokens,
      costUsd: providerId === "local" ? 0 : undefined,
    });
  }
  callbacks.onWire?.("in", { standard: "openai-compatible", done: true, inputTokens, outputTokens });
  callbacks.onDone();
}
