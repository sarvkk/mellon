export type AcpAgentId = "agy" | "claude" | "codex" | "opencode" | "copilot" | "grok" | "local" | "api";

export const ACP_AGENT_IDS: AcpAgentId[] = [
  "agy",
  "claude",
  "codex",
  "opencode",
  "copilot",
  "grok",
  "local",
  "api",
];

export const ACP_CLI_AGENT_IDS: AcpAgentId[] = ["agy", "claude", "codex", "opencode", "copilot", "grok"];

export type AcpSessionMode = "default" | "plan" | "accept-edits";

export type LearningMode = "explain" | "plan" | "feynman" | "quiz" | "code" | "crucible";

export const TEXT_ATTACHMENT_NAME_RE =
  /\.(txt|md|markdown|json|csv|yaml|yml|xml|html|css|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|sql)$/i;

export interface AcpProviderCapabilities {
  /** Supports a reasoning effort / thought-level config option */
  supportsEffort: boolean;
  /** Supports ACP session rollback / checkpoints */
  supportsRollback: boolean;
  /** Accepts file/image attachments on prompts */
  supportsAttachments: boolean;
  /** Speaks ACP v2 features (experimental) */
  supportsAcpV2: boolean;
  /** Emits ACP v2 subagent lifecycle events (subagent_* / subagent.*) */
  supportsSubagentEvents?: boolean;
  /** Emits ACP v2 background shell/terminal events */
  supportsBackgroundShells?: boolean;
  /** Can ask for interactive tool permission approval */
  supportsPermissionRequests: boolean;
}

export interface AcpAgentConfig {
  id: AcpAgentId;
  label: string;
  shortLabel: string;
  command: string;
  args: string[];
  transport: "stdio" | "http";
  modes: AcpSessionMode[];
  accent: string;
  description: string;
  installHint: string;
  loginHint: string;
  envVar: string;
  /** Optional extra environment variables from user ACP overrides */
  env?: Record<string, string>;
  capabilities: AcpProviderCapabilities;
}

export interface AcpBinaryStatus {
  id: AcpAgentId;
  command: string;
  installed: boolean;
  installHint?: string;
  path?: string;
  version?: string;
}

export interface AcpConfigOptionValue {
  value: string;
  name: string;
  description?: string;
}

export const DEFAULT_MODELS_BY_AGENT: Record<AcpAgentId, AcpConfigOptionValue[]> = {
  agy: [
    { value: "gemini-4-neon", name: "Gemini Neon", description: "Antigravity flagship reasoning model" },
    { value: "gemini-4-carbon", name: "Gemini Carbon", description: "Fast coding and synthesis" },
    { value: "gemini-3-pro", name: "Gemini 3 Pro", description: "General purpose reasoning" },
    { value: "gemini-3-flash", name: "Gemini 3 Flash", description: "Low-latency study turns" },
  ],
  claude: [
    { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", description: "Balanced reasoning & coding" },
    { value: "claude-opus-4-5", name: "Claude Opus 4.5", description: "Deep architecture & complex proofs" },
    { value: "claude-haiku-4-5", name: "Claude Haiku 4.5", description: "Fast drills and quick checks" },
  ],
  codex: [
    { value: "gpt-5.4", name: "GPT-5.4", description: "OpenAI flagship reasoning model" },
    { value: "gpt-5.2-codex", name: "GPT-5.2 Codex", description: "Code-specialized Codex model" },
    { value: "gpt-5-mini", name: "GPT-5 Mini", description: "Fast, low-cost study turns" },
  ],
  opencode: [
    { value: "opencode/deepseek-v4.1-flash-free", name: "DeepSeek V4.1 Flash", description: "OpenCode default" },
    { value: "anthropic/claude-sonnet-4-5", name: "Claude Sonnet 4.5", description: "Anthropic via OpenCode" },
    { value: "openai/gpt-5", name: "GPT-5", description: "OpenAI via OpenCode" },
    { value: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro", description: "Google via OpenCode" },
  ],
  copilot: [
    { value: "auto", name: "Auto (Copilot default)", description: "Let Copilot CLI choose the best model" },
    { value: "claude-sonnet-4.5", name: "Claude Sonnet 4.5", description: "Balanced coding & explanation" },
    { value: "claude-opus-4.5", name: "Claude Opus 4.5", description: "Deep architecture & proofs" },
    { value: "gpt-5.4", name: "GPT-5.4", description: "OpenAI flagship via Copilot" },
    { value: "gpt-5.2-codex", name: "GPT-5.2 Codex", description: "Code-specialized via Copilot" },
    { value: "gemini-2.5-pro", name: "Gemini 2.5 Pro", description: "Google reasoning via Copilot" },
  ],
  grok: [
    { value: "composer-2", name: "Composer 2", description: "Grok Build default coding & reasoning model" },
    { value: "grok-build", name: "Grok Build", description: "xAI flagship coding & reasoning model" },
    { value: "grok-code-fast-1", name: "Grok Code Fast", description: "Low-latency coding & study drills" },
    { value: "grok-4", name: "Grok 4", description: "General-purpose flagship reasoning" },
  ],
  local: [
    { value: "llama3.2", name: "llama3.2", description: "Ollama local model" },
    { value: "qwen2.5-coder:7b", name: "qwen2.5-coder:7b", description: "Ollama coding model" },
    { value: "deepseek-r1:8b", name: "deepseek-r1:8b", description: "Local reasoning model" },
  ],
  api: [
    { value: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4 (OpenRouter)", description: "OpenRouter" },
    { value: "openai/gpt-4.1", name: "GPT-4.1 (OpenRouter)", description: "OpenRouter" },
    { value: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro (OpenRouter)", description: "OpenRouter" },
    { value: "deepseek/deepseek-r1", name: "DeepSeek R1 (OpenRouter)", description: "OpenRouter" },
  ],
};

export const DEFAULT_EFFORT_OPTIONS: AcpConfigOptionValue[] = [
  { value: "default", name: "Default effort" },
  { value: "low", name: "Low" },
  { value: "medium", name: "Medium" },
  { value: "high", name: "High" },
  { value: "max", name: "Max" },
];

export interface AcpConfigOption {
  id: string;
  name: string;
  category?: string;
  type: string;
  description?: string;
  currentValue?: string;
  options?: AcpConfigOptionValue[];
}

export interface AcpSessionInfo {
  sessionId: string;
  configOptions: AcpConfigOption[];
  currentModeId?: string;
  availableModes: { id: string; name: string; description?: string }[];
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface ThinkingStep {
  activityOrder?: number;
  id: string;
  category: "steps" | "reasoning" | "search" | "coding";
  label: string;
  detail?: string;
  status: "running" | "done";
}

export interface ToolCallChip {
  activityOrder?: number;
  id: string;
  tool: string;
  title: string;
  subtitle?: string;
  status: "running" | "done" | "error";
  addedLines?: number;
  removedLines?: number;
  preview?: string;
}

export interface StudyPlanStep {
  id: string;
  title: string;
  activeLabel: string;
  metric?: string;
  status: "done" | "working" | "waiting" | "todo";
  requiresApproval?: boolean;
  approvalPrompt?: string;
}

export interface ApprovalQuestion {
  id: string;
  prompt: string;
  options: { id: string; label: string; hint?: string }[];
}

export interface ContextChunk {
  id: string;
  title: string;
  sourceType: "DOC" | "CODE" | "PAPER" | "NOTE";
  sourceName: string;
  chars: number;
  excerpt: string;
}

export interface SourceLink {
  title: string;
  domain: string;
  url: string;
}

export interface CodeDiffSnippet {
  filename: string;
  language: string;
  code: string;
  diff?: string;
}

export interface UsageSnapshot {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedReadTokens: number;
  totalTokens: number;
  contextUsed: number;
  contextLimit: number;
  costUsd: number;
  currency?: string;
  estimated?: boolean;
}

export function contextLimitForModel(agentId: AcpAgentId, model?: string): number {
  const m = (model || "").toLowerCase();
  if (m.includes("gemini")) return 1_000_000;
  if (m.includes("claude")) return 200_000;
  if (m.includes("gpt-5") || m.includes("codex")) return 272_000;
  if (m.includes("grok") || agentId === "grok") return 256_000;
  if (m.includes("deepseek")) return 128_000;
  if (agentId === "agy") return 1_000_000;
  if (agentId === "claude" || agentId === "copilot") return 200_000;
  if (agentId === "codex") return 272_000;
  return 128_000;
}

export interface AcpAttachment {
  name: string;
  mimeType: string;
  size: number;
  data: string;
}

export interface HarnessTurn {
  id: string;
  role: "user" | "assistant";
  agentId: AcpAgentId;
  model?: string;
  sessionMode: AcpSessionMode;
  learningMode: LearningMode;
  prompt: string;
  attachments?: AcpAttachment[];
  createdAt: string;
  elapsedSeconds: number;
  firstTextMs?: number;
  isStreaming: boolean;
  incomplete?: boolean;
  /** Terminal error message if this turn failed. */
  error?: string;
  roadmapOverride?: import("../roadmap").Roadmap;
  /** Last durable terminal event represented in this snapshot. */
  streamEndSeq?: number;
  thinkingSteps: ThinkingStep[];
  toolCalls: ToolCallChip[];
  taskPlan?: {
    activityOrder?: number;
    title: string;
    steps: StudyPlanStep[];
  };
  approval?: {
    id: string;
    status: "pending" | "approved" | "skipped";
    questions: ApprovalQuestion[];
    answers: Record<string, string>;
  };
  answerMarkdown: string;
  sources: SourceLink[];
  followUps: string[];
  codeSnippet?: CodeDiffSnippet;
  contextChunks: ContextChunk[];
  usage?: UsageSnapshot;
  rawWireEvents: { timestamp: string; direction: "out" | "in"; payload: unknown }[];
  /** Hidden git-ref workspace checkpoint captured before a /code turn. */
  checkpoint?: {
    id: string;
    ref: string;
    commit: string;
    createdAt: string;
    label?: string;
    trackId?: string;
    turnId?: string;
  };
}

export const ACP_AGENTS: Record<AcpAgentId, AcpAgentConfig> = {
  agy: {
    id: "agy",
    label: "Antigravity (agy acp)",
    shortLabel: "Antigravity",
    command: "agy",
    args: ["acp"],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#2563eb",
    description: "Google Antigravity CLI over ACP stdio with multi-model picker.",
    installHint: "Install Antigravity CLI and ensure `agy` is on your PATH",
    loginHint: "agy acp --login",
    envVar: "AGY_BIN",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: true,
    },
  },
  claude: {
    id: "claude",
    label: "Claude Code (claude-agent-acp)",
    shortLabel: "Claude Code",
    command: "claude-agent-acp",
    args: [],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#d97757",
    description: "Anthropic Claude Code over the official ACP adapter.",
    installHint: "npm i -g @zed-industries/claude-agent-acp",
    loginHint: "claude login",
    envVar: "CLAUDE_ACP_BIN",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: true,
      supportsPermissionRequests: true,
      supportsSubagentEvents: true,
      supportsBackgroundShells: true,
    },
  },
  codex: {
    id: "codex",
    label: "OpenAI Codex (codex-acp)",
    shortLabel: "Codex",
    command: "codex-acp",
    args: [],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#10a37f",
    description: "OpenAI Codex CLI over the official ACP adapter.",
    installHint: "npm install --global @agentclientprotocol/codex-acp",
    loginHint: "codex login",
    envVar: "CODEX_ACP_BIN",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: true,
    },
  },
  opencode: {
    id: "opencode",
    label: "OpenCode (opencode acp)",
    shortLabel: "OpenCode",
    command: "opencode",
    args: ["acp"],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#0f766e",
    description: "OpenCode local ACP server with multi-provider models and reasoning effort.",
    installHint: "curl -fsSL https://opencode.ai/install | bash",
    loginHint: "opencode auth login",
    envVar: "OPENCODE_BIN",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: true,
    },
  },
  copilot: {
    id: "copilot",
    label: "GitHub Copilot (copilot --acp)",
    shortLabel: "Copilot",
    command: "copilot",
    args: ["--acp"],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#7c3aed",
    description: "GitHub Copilot CLI running in ACP mode.",
    installHint: "npm i -g @github/copilot",
    loginHint: "copilot  # then run /login",
    envVar: "COPILOT_BIN",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: true,
      supportsSubagentEvents: true,
    },
  },
  grok: {
    id: "grok",
    label: "Grok Build (@cursor/sdk)",
    shortLabel: "Grok Build",
    command: "@cursor/sdk",
    args: [],
    transport: "stdio",
    modes: ["default", "plan", "accept-edits"],
    accent: "#111827",
    description: "Grok Build powered by the official Cursor Agents SDK (@cursor/sdk).",
    installHint: "Bundled via @cursor/sdk — no separate CLI binary needed",
    loginHint: "Set GROK_BUILD_API_KEY or CURSOR_API_KEY, or POST /api/acp/grok-login for browser sign-in",
    envVar: "GROK_BUILD_API_KEY",
    capabilities: {
      supportsEffort: true,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: true,
    },
  },
  local: {
    id: "local",
    label: "Local Models (Ollama / llama.cpp)",
    shortLabel: "Local",
    command: "http://127.0.0.1:11434",
    args: [],
    transport: "http",
    modes: ["default", "plan"],
    accent: "#65a30d",
    description: "Local models via Ollama, llama.cpp server, LM Studio, or any local endpoint.",
    installHint: "Run `ollama serve` or `llama-server --port 8080` and configure in Settings → Providers",
    loginHint: "No login needed — configure endpoint in Settings → Providers",
    envVar: "OLLAMA_HOST",
    capabilities: {
      supportsEffort: false,
      supportsRollback: false,
      supportsAttachments: false,
      supportsAcpV2: false,
      supportsPermissionRequests: false,
    },
  },
  api: {
    id: "api",
    label: "API Provider (OpenRouter / Custom)",
    shortLabel: "API",
    command: "https://openrouter.ai/api/v1",
    args: [],
    transport: "http",
    modes: ["default", "plan"],
    accent: "#ea580c",
    description: "Bring your own API key via OpenRouter, OpenAI-compatible, or Anthropic standards.",
    installHint: "Configure base URL, API standard, and key in Settings → Providers",
    loginHint: "Set API key in Settings → Providers (or OPENROUTER_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY)",
    envVar: "OPENROUTER_API_KEY",
    capabilities: {
      supportsEffort: false,
      supportsRollback: false,
      supportsAttachments: true,
      supportsAcpV2: false,
      supportsPermissionRequests: false,
    },
  },
};

export function normalizeAcpAgentId(value: unknown, fallback: AcpAgentId = "opencode"): AcpAgentId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ACP_AGENTS, value)
    ? (value as AcpAgentId)
    : fallback;
}

export function acpInstallHint(id: AcpAgentId, platform: NodeJS.Platform): string {
  if (id === "codex" && platform === "linux") {
    return 'npm install --global --prefix "$HOME/.local" @agentclientprotocol/codex-acp';
  }
  return ACP_AGENTS[id].installHint;
}

export function modelConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find((c) => c.id === "model" || c.category === "model");
}

export function effortConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find(
    (c) => c.id === "effort" || c.id === "reasoning_effort" || c.category === "thought_level" || c.category === "effort",
  );
}

export function speedConfigFor(info?: AcpSessionInfo) {
  return info?.configOptions.find(
    (c) => c.id === "speed" || c.id === "service_tier" || c.category === "speed",
  );
}

export function resolveSpeedForSession(
  info: AcpSessionInfo | undefined,
  selectedSpeed?: string,
): { options: AcpConfigOptionValue[]; value?: string } {
  const config = speedConfigFor(info);
  const options = config?.options && config.options.length > 1 ? config.options : [];
  if (options.length === 0) {
    // Keep an explicit saved selection only before the session has been probed.
    return { options: [], value: !info && selectedSpeed ? selectedSpeed : undefined };
  }
  if (selectedSpeed && options.some((opt) => opt.value === selectedSpeed)) {
    return { options, value: selectedSpeed };
  }
  if (config?.currentValue && options.some((opt) => opt.value === config.currentValue)) {
    return { options, value: config.currentValue };
  }
  const defaultOpt = options.find((opt) => opt.value === "default");
  return { options, value: defaultOpt?.value ?? options[0]?.value };
}
