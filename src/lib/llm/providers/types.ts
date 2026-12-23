import type {
  AcpAttachment,
  AcpConfigOptionValue,
  AcpSessionMode,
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

export interface HttpProbeResult {
  models: AcpConfigOptionValue[];
  reachable: boolean;
  detail?: string;
}

export interface HttpDialectContext {
  providerId: HttpProviderId;
  config: HttpProviderConfig;
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userText: string;
  imageAttachments: AcpAttachment[];
  history: HttpTurnHistoryItem[];
  cwd?: string;
  sessionMode: AcpSessionMode;
  tools?: HttpToolDefinition[];
  executeTool?: HttpToolExecutor;
  signal?: AbortSignal;
  callbacks: HttpStreamCallbacks;
}
