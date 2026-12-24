import type { AcpConfigOptionValue } from "@/lib/acp/protocol";
import type { HttpDialectContext, HttpProbeResult, HttpProviderConfig } from "./types";

export async function probeOllamaModels(
  config: HttpProviderConfig,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<HttpProbeResult> {
  const res = await fetch(`${baseUrl}/api/tags`, {
    signal,
    cache: "no-store",
  });
  if (!res.ok) {
    return { models: [], reachable: false, detail: `HTTP ${res.status} from ${baseUrl}/api/tags` };
  }
  const data = (await res.json()) as {
    models?: Array<{
      name?: string;
      model?: string;
      details?: { parameter_size?: string; family?: string };
    }>;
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

export async function runOllamaPrompt(ctx: HttpDialectContext): Promise<void> {
  const { baseUrl, model, systemPrompt, userText, imageAttachments, history, signal, callbacks } =
    ctx;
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
}
