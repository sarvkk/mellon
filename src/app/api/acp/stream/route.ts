import { NextRequest, NextResponse } from "next/server";
import { cancelLiveAcpPrompt, runLiveAcpPrompt } from "@/lib/acp/manager";
import {
  ACP_AGENT_IDS,
  contextLimitForModel,
  type AcpAgentId,
  type AcpSessionMode,
  type LearningMode,
  type UsageSnapshot,
  type AcpAttachment,
} from "@/lib/acp/protocol";
import {
  DEFAULT_HTTP_PROVIDERS,
  isHttpAgentId,
  runHttpProviderPrompt,
  type HttpProviderConfig,
  type HttpTurnHistoryItem,
} from "@/lib/llm/providers";
import { buildProjectContextPrompt } from "@/lib/projects-server";
import { isAllowedProjectPath } from "@/lib/project-registry";
import { getHttpToolDefinitions, executeHttpTool } from "@/lib/llm/tools";
import { KNOWLEDGE_GRAPH_SYSTEM_INSTRUCTION } from "@/lib/knowledge-graph";

const VALID_AGENTS = new Set<AcpAgentId>(ACP_AGENT_IDS);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function estimateCostUsd(
  agentId: AcpAgentId,
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
): number {
  const m = (model || "").toLowerCase();
  if (m.includes("free") || agentId === "copilot" || agentId === "agy" || agentId === "local") return 0;
  const inputRate = m.includes("opus") ? 15 : m.includes("sonnet") ? 3 : 1.5;
  const outputRate = m.includes("opus") ? 75 : m.includes("sonnet") ? 15 : 6;
  return Number(((inputTokens * inputRate + outputTokens * outputRate) / 1_000_000).toFixed(6));
}

export async function POST(req: NextRequest) {
  let body: {
    prompt?: unknown;
    agentId?: unknown;
    trackId?: unknown;
    sessionMode?: AcpSessionMode;
    learningMode?: LearningMode;
    model?: unknown;
    effort?: unknown;
    cwd?: unknown;
    learnerPrompt?: unknown;
    attachments?: AcpAttachment[];
    providerConfig?: HttpProviderConfig;
    history?: HttpTurnHistoryItem[];
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return NextResponse.json({ error: "prompt is required." }, { status: 400 });
  }

  const rawAgent = typeof body.agentId === "string" ? body.agentId : "agy";
  if (!VALID_AGENTS.has(rawAgent as AcpAgentId)) {
    return NextResponse.json({ error: `Unknown agentId: ${rawAgent}` }, { status: 400 });
  }
  const agentId = rawAgent as AcpAgentId;
  const trackId = typeof body.trackId === "string" && body.trackId.trim() ? body.trackId.trim() : "default";
  const sessionMode: AcpSessionMode = body.sessionMode || "plan";
  const learningMode: LearningMode = body.learningMode || "explain";
  const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
  const effort = typeof body.effort === "string" && body.effort.trim() ? body.effort.trim() : undefined;
  const cwd = typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : undefined;
  const learnerPrompt =
    typeof body.learnerPrompt === "string" && body.learnerPrompt.trim()
      ? body.learnerPrompt.trim().slice(0, 4000)
      : undefined;
  const combinedExtraPrompt = [learnerPrompt, KNOWLEDGE_GRAPH_SYSTEM_INSTRUCTION]
    .filter(Boolean)
    .join("\n\n");
  if (cwd && !isAllowedProjectPath(cwd)) {
    return NextResponse.json(
      { error: "Forbidden: project directory is not registered. Re-open the project in Mellon first." },
      { status: 403 },
    );
  }
  const providerConfig = body.providerConfig;
  const history: HttpTurnHistoryItem[] = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && typeof h.prompt === "string")
        .slice(-20)
        .map((h) => ({ prompt: h.prompt, answer: typeof h.answer === "string" ? h.answer : "" }))
    : [];
  const attachments: AcpAttachment[] = [];
  let attachmentBytes = 0;
  if (Array.isArray(body.attachments)) {
    for (const item of body.attachments.slice(0, 4)) {
      if (
        !item ||
        typeof item.name !== "string" ||
        typeof item.mimeType !== "string" ||
        typeof item.data !== "string"
      ) continue;
      const isImage = item.mimeType.startsWith("image/");
      const isPdf = item.mimeType === "application/pdf";
      const isText =
        item.mimeType.startsWith("text/") ||
        /\.(txt|md|markdown|json|csv|yaml|yml|xml|html|css|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|sql)$/i.test(item.name);
      if (!isImage && !isPdf && !isText) continue;
      const bytes = Math.ceil(item.data.length * 0.75);
      const limit = isPdf ? 8 * 1024 * 1024 : isImage ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
      if (bytes > limit) continue;
      attachmentBytes += bytes;
      if (attachmentBytes > 12 * 1024 * 1024) break;
      attachments.push(item);
    }
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const safeEmit = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const onAbort = () => {
        if (!isHttpAgentId(agentId)) {
          cancelLiveAcpPrompt(agentId, trackId, cwd);
        }
      };
      req.signal.addEventListener("abort", onAbort, { once: true });

      let receivedLiveUsage = false;
      let streamedChars = 0;
      let thinkingChars = 0;
      let liveModel = model;
      const limit = contextLimitForModel(agentId, model);

      const sharedCallbacks = {
        onWire: (direction: "out" | "in", payload: unknown) =>
          safeEmit("wire", { timestamp: new Date().toISOString(), direction, payload }),
        onThinking: (text: string) => {
          thinkingChars += text.length;
          safeEmit("thinking", {
            id: `live-thinking-${agentId}`,
            category: "reasoning",
            label: text.slice(0, 200),
            status: "running",
          });
        },
        onTextDelta: (chunk: string) => {
          streamedChars += chunk.length;
          safeEmit("delta", { text: chunk });
        },
        onUsage: (partial: Partial<UsageSnapshot>) => {
          receivedLiveUsage = true;
          const inputTokens = partial.inputTokens ?? 0;
          const outputTokens = partial.outputTokens ?? 0;
          const reasoningTokens = partial.reasoningTokens ?? 0;
          const cachedReadTokens = partial.cachedReadTokens ?? 0;
          const totalTokens =
            partial.totalTokens ?? inputTokens + outputTokens + reasoningTokens;
          const contextLimit =
            partial.contextLimit ?? contextLimitForModel(agentId, liveModel);
          const contextUsed = partial.contextUsed ?? totalTokens;
          const snapshot: UsageSnapshot = {
            inputTokens,
            outputTokens,
            reasoningTokens,
            cachedReadTokens,
            totalTokens,
            contextUsed,
            contextLimit,
            costUsd:
              partial.costUsd ??
              estimateCostUsd(agentId, liveModel, inputTokens, outputTokens),
            currency: partial.currency ?? "USD",
            estimated: false,
          };
          safeEmit("usage", snapshot);
        },
        onDone: () => {
          if (!receivedLiveUsage) {
            const inputTokens = estimateTokens(prompt) + 320;
            const outputTokens = Math.max(1, Math.ceil(streamedChars / 4));
            const reasoningTokens = Math.ceil(thinkingChars / 4);
            const totalTokens = inputTokens + outputTokens + reasoningTokens;
            const snapshot: UsageSnapshot = {
              inputTokens,
              outputTokens,
              reasoningTokens,
              cachedReadTokens: 0,
              totalTokens,
              contextUsed: totalTokens,
              contextLimit: contextLimitForModel(agentId, liveModel) || limit,
              costUsd: estimateCostUsd(agentId, liveModel, inputTokens, outputTokens),
              currency: "USD",
              estimated: true,
            };
            safeEmit("usage", snapshot);
          }
          safeEmit("done", { mode: "live" });
        },
        onError: (message: string) => safeEmit("error", { message }),
      };

      try {
        if (isHttpAgentId(agentId)) {
          const projectContext = cwd ? buildProjectContextPrompt(cwd) : undefined;
          await runHttpProviderPrompt({
            providerId: agentId,
            config: providerConfig ?? DEFAULT_HTTP_PROVIDERS[agentId],
            prompt,
            model,
            learningMode,
            projectContext,
            extraSystemPrompt: combinedExtraPrompt,
            cwd,
            sessionMode,
            tools: getHttpToolDefinitions(sessionMode),
            executeTool: executeHttpTool,
            history,
            attachments,
            signal: req.signal,
            callbacks: {
              ...sharedCallbacks,
              onToolEvent: (event) =>
                safeEmit("tool", {
                  id: event.id,
                  tool: event.kind || "tool",
                  title: event.title,
                  subtitle: event.detail,
                  status: event.status,
                }),
            },
          });
        } else {
          await runLiveAcpPrompt({
            agentId,
            trackId,
            prompt,
            systemContext: combinedExtraPrompt,
            sessionMode,
            model,
            effort,
            cwd,
            attachments,
            callbacks: {
              ...sharedCallbacks,
              onToolEvent: (event) =>
                safeEmit("tool", {
                  id: event.id,
                  tool: event.kind || "tool",
                  title: event.title,
                  subtitle: event.detail,
                  status: event.status,
                }),
              onPermissionRequest: (request) => safeEmit("permission", request),
              onSession: (info) => {
                const mOpt = info.configOptions.find(
                  (c) => c.id === "model" || c.category === "model",
                );
                if (mOpt?.currentValue) liveModel = mOpt.currentValue;
                safeEmit("session", info);
              },
            },
          });
        }
      } catch (err) {
        safeEmit("error", {
          message: err instanceof Error ? err.message : "Live ACP bridge error",
        });
      } finally {
        req.signal.removeEventListener("abort", onAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // stream already closed
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
