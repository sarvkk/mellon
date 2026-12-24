import type { AcpConfigOptionValue } from "@/lib/acp/protocol";
import type { HttpDialectContext, HttpProbeResult, HttpProviderConfig } from "./types";

function openAiModelsUrl(baseUrl: string): string {
  return baseUrl.endsWith("/v1") || baseUrl.includes("/api/v1")
    ? `${baseUrl}/models`
    : `${baseUrl}/v1/models`;
}

function openAiChatCompletionsUrl(baseUrl: string): string {
  return baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : baseUrl.endsWith("/v1") || baseUrl.includes("/api/v1")
      ? `${baseUrl}/chat/completions`
      : `${baseUrl}/v1/chat/completions`;
}

function openAiHeaders(baseUrl: string, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "https://github.com/mellon-acp";
    headers["X-Title"] = "Mellon";
  }
  return headers;
}

export async function probeOpenAiCompatibleModels(
  config: HttpProviderConfig,
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<HttpProbeResult> {
  const modelsUrl = openAiModelsUrl(baseUrl);
  const res = await fetch(modelsUrl, {
    headers: openAiHeaders(baseUrl, apiKey),
    signal,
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
}

export async function runOpenAiCompatiblePrompt(ctx: HttpDialectContext): Promise<void> {
  const {
    providerId,
    config,
    baseUrl,
    apiKey,
    model,
    systemPrompt,
    userText,
    imageAttachments,
    history,
    cwd,
    sessionMode,
    tools,
    executeTool,
    signal,
    callbacks,
  } = ctx;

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

  const endpoint = openAiChatCompletionsUrl(baseUrl);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...openAiHeaders(baseUrl, apiKey),
  };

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
        callbacks.onError(
          `${config.label} error (${res.status}): ${errPreview.slice(0, 300) || res.statusText}`,
        );
        return;
      }
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "");
      callbacks.onError(
        `${config.label} error (${res.status}): ${errText.slice(0, 300) || res.statusText}`,
      );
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
  callbacks.onWire?.("in", {
    standard: "openai-compatible",
    done: true,
    inputTokens,
    outputTokens,
  });
  callbacks.onDone();
}
