import type { AcpAttachment, AcpConfigOptionValue, AcpSessionMode, LearningMode } from "@/lib/acp/protocol";
import {
  DEFAULT_HTTP_PROVIDERS,
  buildStudySystemPrompt,
  resolveEnvApiKey,
  validateProviderBaseUrl,
} from "./providers/config";
import { probeAnthropicModels, runAnthropicPrompt } from "./providers/anthropic";
import { probeOllamaModels, runOllamaPrompt } from "./providers/ollama";
import { probeOpenAiCompatibleModels, runOpenAiCompatiblePrompt } from "./providers/openai";
import type {
  HttpProviderConfig,
  HttpProviderId,
  HttpStreamCallbacks,
  HttpToolDefinition,
  HttpToolExecutor,
  HttpTurnHistoryItem,
} from "./providers/types";

export {
  HTTP_PROVIDER_PRESETS,
  DEFAULT_HTTP_PROVIDERS,
  HTTP_PROVIDERS_STORAGE_KEY,
  isHttpAgentId,
  resolveEnvApiKey,
  stripProviderApiKeys,
  validateProviderBaseUrl,
} from "./providers/config";
export type {
  ApiStandard,
  HttpProviderConfig,
  HttpProviderId,
  HttpTurnHistoryItem,
  HttpToolDefinition,
  HttpToolExecutor,
} from "./providers/types";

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
      return await probeOllamaModels(config, baseUrl, controller.signal);
    }
    if (config.standard === "anthropic") {
      return await probeAnthropicModels(config, baseUrl, apiKey, controller.signal);
    }
    return await probeOpenAiCompatibleModels(config, baseUrl, apiKey, controller.signal);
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
    callbacks.onError(
      `No model selected for ${config.label}. Pick a model or set a custom model ID in Settings → Providers.`,
    );
    return;
  }

  const systemPrompt = buildStudySystemPrompt(learningMode, projectContext, extraSystemPrompt);
  const userText = buildUserTextWithAttachments(prompt, attachments);
  const imageAttachments = (attachments ?? []).filter((a) => a.mimeType.startsWith("image/"));

  const ctx = {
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
  };

  if (config.standard === "ollama") {
    await runOllamaPrompt(ctx);
    return;
  }
  if (config.standard === "anthropic") {
    await runAnthropicPrompt(ctx);
    return;
  }
  await runOpenAiCompatiblePrompt(ctx);
}
