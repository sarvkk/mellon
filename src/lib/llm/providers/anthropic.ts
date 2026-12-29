import type { AcpConfigOptionValue } from "@/lib/acp/protocol";
import { historyToChatMessages, withCustomModel } from "./config";
import type { HttpDialectContext, HttpProbeResult, HttpProviderConfig } from "./types";

export async function probeAnthropicModels(
  config: HttpProviderConfig,
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<HttpProbeResult> {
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
        ? [
            { value: config.customModel.trim(), name: config.customModel.trim(), description: "Custom model" },
            ...fallback,
          ]
        : fallback,
      reachable: false,
      detail: "Add an Anthropic API key in Settings → Providers or set ANTHROPIC_API_KEY",
    };
  }
  try {
    const res = await fetch(`${baseUrl}/v1/models`, {
      headers,
      signal,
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
        return { models: withCustomModel(live, config.customModel), reachable: true };
      }
    }
  } catch {
  }
  return { models: fallback, reachable: Boolean(apiKey) };
}

function isOfficialAnthropicHost(endpoint: string): boolean {
  try {
    return new URL(endpoint).hostname.toLowerCase() === "api.anthropic.com";
  } catch {
    return false;
  }
}

function readTokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function withHistoryCacheControl(
  historyMessages: Array<{ role: "user" | "assistant"; content: string }>,
): Array<{ role: "user" | "assistant"; content: string | Array<Record<string, unknown>> }> {
  for (let i = historyMessages.length - 1; i >= 0; i--) {
    const msg = historyMessages[i];
    if (msg.content.trim().length > 0) {
      const next: Array<{
        role: "user" | "assistant";
        content: string | Array<Record<string, unknown>>;
      }> = historyMessages.slice();
      next[i] = {
        ...msg,
        content: [{ type: "text", text: msg.content, cache_control: { type: "ephemeral" } }],
      };
      return next;
    }
  }
  return historyMessages;
}

interface AnthropicUsagePayload {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export async function runAnthropicPrompt(ctx: HttpDialectContext): Promise<void> {
  const {
    baseUrl,
    apiKey,
    model,
    systemPrompt,
    userText,
    imageAttachments,
    history,
    signal,
    callbacks,
  } = ctx;
  if (!apiKey) {
    callbacks.onError(
      "Missing API key for Anthropic endpoint. Set it in Settings → Providers or ANTHROPIC_API_KEY.",
    );
    return;
  }

  const endpoint = baseUrl.endsWith("/v1") ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`;
  const isOfficialHost = isOfficialAnthropicHost(endpoint);

  const userContent: Array<Record<string, unknown>> = [
    ...imageAttachments.map((img) => ({
      type: "image",
      source: { type: "base64", media_type: img.mimeType, data: img.data },
    })),
    { type: "text", text: userText },
  ];

  const rawHistory = historyToChatMessages(history);
  const historyMessages = isOfficialHost ? withHistoryCacheControl(rawHistory) : rawHistory;
  const messages = [
    ...historyMessages,
    { role: "user", content: imageAttachments.length > 0 ? userContent : userText },
  ];
  const systemField = isOfficialHost
    ? systemPrompt.trim().length > 0
      ? [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }]
      : undefined
    : systemPrompt;

  callbacks.onWire?.("out", {
    standard: "anthropic",
    endpoint,
    model,
    messageCount: messages.length,
  });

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
      ...(systemField !== undefined ? { system: systemField } : {}),
      messages,
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    callbacks.onError(
      `Anthropic API error (${res.status}): ${errText.slice(0, 300) || res.statusText}`,
    );
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let uncachedInputTokens = 0;
  let cacheCreationInputTokens = 0;
  let cacheReadInputTokens = 0;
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
          message?: { usage?: AnthropicUsagePayload };
          delta?: { type?: string; text?: string; thinking?: string };
          usage?: AnthropicUsagePayload;
          error?: { message?: string };
        };
        if (ev.type === "error" && ev.error?.message) {
          callbacks.onError(ev.error.message);
          return;
        }
        if (ev.type === "message_start" && ev.message?.usage) {
          const u = ev.message.usage;
          uncachedInputTokens = readTokenCount(u.input_tokens) ?? uncachedInputTokens;
          cacheCreationInputTokens =
            readTokenCount(u.cache_creation_input_tokens) ?? cacheCreationInputTokens;
          cacheReadInputTokens = readTokenCount(u.cache_read_input_tokens) ?? cacheReadInputTokens;
          outputTokens = readTokenCount(u.output_tokens) ?? outputTokens;
        }
        if (ev.type === "content_block_delta") {
          if (ev.delta?.type === "thinking_delta" && ev.delta.thinking) {
            callbacks.onThinking?.(ev.delta.thinking);
          } else if (ev.delta?.text) {
            callbacks.onTextDelta(ev.delta.text);
          }
        }
        if (ev.type === "message_delta" && ev.usage) {
          const u = ev.usage;
          uncachedInputTokens = readTokenCount(u.input_tokens) ?? uncachedInputTokens;
          cacheCreationInputTokens =
            readTokenCount(u.cache_creation_input_tokens) ?? cacheCreationInputTokens;
          cacheReadInputTokens = readTokenCount(u.cache_read_input_tokens) ?? cacheReadInputTokens;
          outputTokens = readTokenCount(u.output_tokens) ?? outputTokens;
        }
      } catch {
        // ignore malformed SSE frame
      }
    }
  }

  // Match UsageAnalytics' inclusive input convention for `agentId === "api"`.
  const inputTokens = uncachedInputTokens + cacheCreationInputTokens + cacheReadInputTokens;
  if (inputTokens > 0 || outputTokens > 0) {
    callbacks.onUsage?.({
      inputTokens,
      outputTokens,
      cachedReadTokens: cacheReadInputTokens,
      totalTokens: inputTokens + outputTokens,
      contextUsed: inputTokens + outputTokens,
    });
  }
  callbacks.onWire?.("in", {
    standard: "anthropic",
    done: true,
    inputTokens,
    outputTokens,
    cachedReadTokens: cacheReadInputTokens,
    cacheCreationInputTokens,
  });
  callbacks.onDone();
}
