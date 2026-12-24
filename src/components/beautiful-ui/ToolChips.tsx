"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  Copy,
  Database,
  FileText,
  Loader2,
  Search,
  SquareTerminal,
  Terminal,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ToolCallChip } from "@/lib/acp/protocol";

interface ParsedToolView {
  label: string;
  secondary?: string;
  kindLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  bodyText: string;
  isCodeLike: boolean;
  rawId?: string;
}

const OPAQUE_ID_RE = /^(?:custom_call|call|toolu|tc|fn)[_-][a-zA-Z0-9_-]{8,}$/;

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function dedupeLines(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out.join("\n");
}

function parseToolView(tool: ToolCallChip): ParsedToolView {
  const rawBody = tool.preview || tool.subtitle || "";
  const deduped = dedupeLines(rawBody);
  const firstLine = deduped.split("\n")[0] || "";
  const parsed =
    tryParseJsonObject(tool.subtitle || "") ||
    tryParseJsonObject(firstLine) ||
    tryParseJsonObject(deduped);

  const rawTitle = (tool.title || "").trim();
  const isOpaqueTitle = !rawTitle || OPAQUE_ID_RE.test(rawTitle);

  const description =
    typeof parsed?.description === "string" ? parsed.description.trim() : "";
  const command =
    typeof parsed?.command === "string"
      ? parsed.command.trim()
      : typeof parsed?.cmd === "string"
        ? parsed.cmd.trim()
        : "";
  const query =
    typeof parsed?.query === "string"
      ? parsed.query.trim()
      : typeof parsed?.sql === "string"
        ? parsed.sql.trim()
        : "";
  const filePath =
    typeof parsed?.path === "string"
      ? parsed.path.trim()
      : typeof parsed?.file === "string"
        ? parsed.file.trim()
        : typeof parsed?.file_path === "string"
          ? parsed.file_path.trim()
          : "";
  const pattern =
    typeof parsed?.pattern === "string" ? parsed.pattern.trim() : "";

  const toolKind = (tool.tool || "").toLowerCase();

  let icon: ParsedToolView["icon"] = Wrench;
  let kindLabel = "Tool";
  if (toolKind === "subagent" || toolKind.startsWith("subagent_")) {
    icon = Bot;
    kindLabel = "Subagent";
  } else if (
    toolKind === "background_shell" ||
    toolKind === "background" ||
    toolKind.startsWith("background_shell")
  ) {
    icon = SquareTerminal;
    kindLabel = "Background shell";
  } else if (toolKind === "terminal" && !command && !parsed && !deduped) {
    icon = SquareTerminal;
    kindLabel = "Background shell";
  } else if (command || toolKind.includes("shell") || toolKind.includes("bash") || toolKind.includes("exec")) {
    icon = Terminal;
    kindLabel = "Shell";
  } else if (query || toolKind.includes("sql") || toolKind.includes("db")) {
    icon = Database;
    kindLabel = "SQL";
  } else if (pattern || toolKind.includes("search") || toolKind.includes("grep") || toolKind.includes("glob")) {
    icon = Search;
    kindLabel = "Search";
  } else if (filePath || toolKind.includes("read") || toolKind.includes("write") || toolKind.includes("edit") || toolKind.includes("file")) {
    icon = FileText;
    kindLabel = "File";
  }

  const label = !isOpaqueTitle
    ? rawTitle
    : description || kindLabel;

  const secondary = command || query || filePath || pattern || (!parsed && tool.subtitle ? tool.subtitle : undefined);

  let bodyText = "No details captured.";
  let isCodeLike = false;
  if (command) {
    bodyText = command;
    isCodeLike = true;
  } else if (query) {
    bodyText = query;
    isCodeLike = true;
  } else if (parsed) {
    const cleanCopy = { ...parsed };
    if (description) delete cleanCopy.description;
    bodyText =
      Object.keys(cleanCopy).length > 0
        ? JSON.stringify(cleanCopy, null, 2)
        : JSON.stringify(parsed, null, 2);
    isCodeLike = true;
  } else if (deduped) {
    bodyText = deduped;
    isCodeLike = deduped.includes("\n") || deduped.startsWith("{") || deduped.startsWith("$");
  }

  return {
    label,
    secondary,
    kindLabel,
    icon,
    bodyText,
    isCodeLike,
    rawId: isOpaqueTitle && rawTitle ? rawTitle : undefined,
  };
}

export const ToolChips = React.memo(function ToolChips({
  tools,
  isStreaming = false,
}: {
  tools: ToolCallChip[];
  isStreaming?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [groupOpen, setGroupOpen] = React.useState(false);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  if (!tools.length) return null;

  const runningCount = tools.filter((t) => t.status === "running").length;
  const errorCount = tools.filter((t) => t.status === "error").length;
  const parsedViews = tools.map((tool) => parseToolView(tool));
  const latestView = parsedViews[parsedViews.length - 1];
  const kindCounts = new Map<string, number>();
  for (const view of parsedViews) {
    kindCounts.set(view.kindLabel, (kindCounts.get(view.kindLabel) ?? 0) + 1);
  }
  const summary = Array.from(kindCounts.entries())
    .map(([label, count]) => `${count} ${label.toLowerCase()}${count === 1 ? "" : "s"}`)
    .join(" · ");
  const live = isStreaming || runningCount > 0;

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
      },
      () => {
        // ignore clipboard denial
      },
    );
  };

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-panel">
      {/* Progressive disclosure: one crisp live status line, expanding on demand */}
      <button
        type="button"
        onClick={() => setGroupOpen((o) => !o)}
        aria-expanded={groupOpen}
        className={cn(
          "flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition-colors motion-reduce:transition-none hover:bg-panel-2/80",
          live ? "text-ink" : "text-dim",
          groupOpen && "border-b border-line bg-panel-2/40",
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {live ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-brand motion-reduce:animate-none" />
          ) : errorCount > 0 ? (
            <AlertCircle className="h-3 w-3 shrink-0 text-danger" />
          ) : (
            <Check className="h-3 w-3 shrink-0 text-ok" />
          )}
          {live && !groupOpen && latestView ? (
            <span className="truncate text-[11.5px] text-ink">
              {latestView.label}
              {tools.length > 1 ? ` · ${tools.length} calls` : ""}
            </span>
          ) : (
            <>
              <span className="font-medium">{summary || `${tools.length} tool calls`}</span>
              <span className="text-dim">
                {live
                  ? runningCount > 0
                    ? `· ${runningCount} running`
                    : "· working"
                  : errorCount > 0
                    ? `· ${errorCount} failed`
                    : "· done"}
              </span>
            </>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-dim transition-transform duration-150 motion-reduce:transition-none",
            !groupOpen && "-rotate-90",
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {groupOpen && (
          <motion.div
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: "easeOut" }}
            className="divide-y divide-line overflow-hidden"
          >
            {tools.map((tool, toolIndex) => {
              const view = parsedViews[toolIndex] ?? parseToolView(tool);
              const Icon = view.icon;
              const isOpen = expandedId === tool.id;
              const isCopied = copiedId === tool.id;

              return (
                <div key={tool.id} className="bg-panel">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : tool.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-panel-2/60"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-dim">
                      {tool.status === "running" ? (
                        <Loader2 className="h-3 w-3 animate-spin text-brand" />
                      ) : tool.status === "error" ? (
                        <AlertCircle className="h-3 w-3 text-danger" />
                      ) : (
                        <Icon className="h-3 w-3 text-dim" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[12.5px] font-medium text-ink">
                          {view.label}
                        </span>
                        <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0 font-mono text-[9.5px] text-dim">
                          {view.kindLabel}
                        </span>
                      </div>
                      {view.secondary && !isOpen && (
                        <p className="mt-0.5 truncate font-mono text-[11px] text-dim">
                          {view.secondary}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {typeof tool.addedLines === "number" && (
                        <span className="font-mono text-[10.5px] text-ok">+{tool.addedLines}</span>
                      )}
                      {typeof tool.removedLines === "number" && (
                        <span className="font-mono text-[10.5px] text-danger">-{tool.removedLines}</span>
                      )}
                      {tool.status === "done" && (
                        <Check className="h-3.5 w-3.5 text-ok/90" />
                      )}
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 text-dim transition-transform duration-150",
                          !isOpen && "-rotate-90",
                        )}
                      />
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                        transition={reduceMotion ? { duration: 0 } : { duration: 0.15, ease: "easeOut" }}
                        className="overflow-hidden border-t border-line bg-canvas/80"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-line/70 px-3 py-1.5 text-[10.5px] text-dim">
                          <span className="truncate font-mono">
                            {view.rawId ? `${view.kindLabel} · ${view.rawId}` : view.kindLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(tool.id, view.bodyText)}
                            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3 text-ok" />
                                <span className="text-ok">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <pre
                          className={cn(
                            "overflow-x-auto px-3 py-2.5 text-[11.5px] leading-relaxed text-ink",
                            view.isCodeLike ? "font-mono whitespace-pre-wrap break-all" : "font-sans",
                          )}
                        >
                          {view.bodyText}
                        </pre>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
