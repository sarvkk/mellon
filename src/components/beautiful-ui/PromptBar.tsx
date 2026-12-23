"use client";

import * as React from "react";
import { Select } from "@base-ui/react/select";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Paperclip,
  Square,
  X,
  Zap,
} from "lucide-react";
import { formatModelLabel } from "@/lib/acp/model-label";
import { Button } from "@/components/ui/button";
import { ModelPickerDialog } from "@/components/harness/ModelPickerDialog";
import { cn } from "@/lib/utils";
import {
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
  type AcpSessionMode,
  type LearningMode,
  type AcpAttachment,
} from "@/lib/acp/protocol";

const SLASH_MODES: { cmd: string; mode: LearningMode; hint: string }[] = [
  { cmd: "/explain", mode: "explain", hint: "First-principles mental model" },
  { cmd: "/plan", mode: "plan", hint: "Step-by-step study roadmap" },
  { cmd: "/feynman", mode: "feynman", hint: "Teach-back and gap check" },
  { cmd: "/quiz", mode: "quiz", hint: "Active recall drill" },
  { cmd: "/code", mode: "code", hint: "Minimal runnable example" },
];

const SESSION_MODE_OPTIONS: {
  value: AcpSessionMode;
  label: string;
  hint: string;
}[] = [
  { value: "plan", label: "Plan", hint: "Read-only — discuss & plan first" },
  { value: "default", label: "Default", hint: "Standard interactive turn" },
  { value: "accept-edits", label: "Accept edits", hint: "Auto-apply file edits" },
];

function ToolbarSelect<T extends string>({
  ariaLabel,
  value,
  options,
  onValueChange,
}: {
  ariaLabel: string;
  value: T;
  options: {
    value: T;
    label: string;
    hint?: string;
  }[];
  onValueChange: (value: T) => void;
}) {
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
    >
      <Select.Trigger
        aria-label={ariaLabel}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-dim outline-none transition-colors hover:bg-panel-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-line-strong"
      >
        <Select.Value>{selected?.label ?? value}</Select.Value>
        <ChevronDown className="h-3 w-3 shrink-0 text-dim" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner side="top" align="start" sideOffset={6} className="z-50">
          <Select.Popup className="min-w-[205px] overflow-hidden rounded-lg border border-line bg-panel p-1 text-ink shadow-xl outline-none data-[starting-style]:opacity-0 data-[starting-style]:translate-y-1 data-[ending-style]:opacity-0 transition-[opacity,transform] duration-150">
            {options.map((opt) => {
              return (
                <Select.Item
                  key={opt.value}
                  value={opt.value}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-xs text-ink outline-none transition-colors data-[highlighted]:bg-panel-2 data-[selected]:font-medium"
                >
                  <div className="min-w-0">
                    <Select.ItemText className="block truncate">{opt.label}</Select.ItemText>
                    {opt.hint && (
                      <span className="block truncate text-[10.5px] font-normal text-dim">
                        {opt.hint}
                      </span>
                    )}
                  </div>
                  <Select.ItemIndicator className="shrink-0 text-brand">
                    <Check className="h-3.5 w-3.5" />
                  </Select.ItemIndicator>
                </Select.Item>
              );
            })}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

export function PromptBar({
  agentId,
  onAgentChange,
  sessionMode,
  onSessionModeChange,
  learningMode,
  onLearningModeChange,
  isStreaming,
  models = [],
  model,
  onModelChange,
  modelsLoading = false,
  modelsLive = false,
  efforts = [],
  effort,
  onEffortChange,
  value: controlledValue,
  onValueChange,
  valueRef,
  textareaRef,
  modelPickerOpen: controlledModelPickerOpen,
  onModelPickerOpenChange,
  onSubmit,
  onStop,
  onQueue,
  onSteer,
  queuedPrompt,
  onClearQueued,
  resetKey,
  compactNewThread = false,
  agentStatuses,
  agentSessions,
  selectedModels,
  selectedEfforts,
  probeErrors,
  probingAgent,
  onRecheck,
  onCopyCommand,
  onOpenSettings,
  onSelectModelForAgent,
  onSelectEffortForAgent,
}: {
  agentId: AcpAgentId;
  onAgentChange: (id: AcpAgentId) => void;
  sessionMode: AcpSessionMode;
  onSessionModeChange: (m: AcpSessionMode) => void;
  learningMode: LearningMode;
  onLearningModeChange: (m: LearningMode) => void;
  isStreaming: boolean;
  models?: AcpConfigOptionValue[];
  model?: string;
  onModelChange?: (model: string) => void;
  modelsLoading?: boolean;
  modelsLive?: boolean;
  efforts?: AcpConfigOptionValue[];
  effort?: string;
  onEffortChange?: (effort: string) => void;
  value?: string;
  onValueChange?: (value: string) => void;
  valueRef?: React.MutableRefObject<string>;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  modelPickerOpen?: boolean;
  onModelPickerOpenChange?: (open: boolean) => void;
  onSubmit: (prompt: string, attachments?: AcpAttachment[]) => void;
  onStop?: () => void;
  /** Queue a follow-up prompt while a turn is streaming. */
  onQueue?: (prompt: string, attachments?: AcpAttachment[]) => void;
  /** Interrupt the running turn and immediately send this prompt. */
  onSteer?: (prompt: string, attachments?: AcpAttachment[]) => void;
  queuedPrompt?: string | null;
  onClearQueued?: () => void;
  /** Changing this (e.g. the active track id) resets local text, pending debounce, and attachments. */
  resetKey?: string;
  /** When true (new/empty track), hides ACP runtime/model/effort plumbing to keep focus on learning. */
  compactNewThread?: boolean;
  agentStatuses?: AcpBinaryStatus[];
  agentSessions?: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels?: Partial<Record<AcpAgentId, string>>;
  selectedEfforts?: Partial<Record<AcpAgentId, string>>;
  probeErrors?: Partial<Record<AcpAgentId, string>>;
  probingAgent?: AcpAgentId | null;
  onRecheck?: () => void;
  onCopyCommand?: (command: string) => void;
  onOpenSettings?: () => void;
  onSelectModelForAgent?: (agentId: AcpAgentId, model: string) => void;
  onSelectEffortForAgent?: (agentId: AcpAgentId, effort: string) => void;
}) {
  const capabilities = ACP_AGENTS[agentId].capabilities;
  const [value, setLocalValue] = React.useState(controlledValue ?? "");
  const debounceTimerRef = React.useRef<number | null>(null);
  const lastEmittedRef = React.useRef<string>(controlledValue ?? "");
  const currentValueRef = React.useRef<string>(controlledValue ?? "");
  const localTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const setTextareaRef = React.useCallback(
    (node: HTMLTextAreaElement | null) => {
      localTextareaRef.current = node;
      if (textareaRef) {
        (textareaRef as React.MutableRefObject<HTMLTextAreaElement | null>).current = node;
      }
    },
    [textareaRef],
  );

  const cancelDebounce = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const applyExternalValue = React.useCallback(
    (next: string) => {
      cancelDebounce();
      lastEmittedRef.current = next;
      currentValueRef.current = next;
      setLocalValue(next);
      if (valueRef) valueRef.current = next;
    },
    [valueRef],
  );

  // Sync only when parent explicitly changes value (draft load, prefill, clear).
  React.useEffect(() => {
    if (controlledValue === undefined) return;
    if (controlledValue === lastEmittedRef.current) return;
    applyExternalValue(controlledValue);
  }, [controlledValue, applyExternalValue]);

  // Hard reset on track switch so a pending debounce can never leak text into another track.
  const lastResetKeyRef = React.useRef(resetKey);
  React.useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    applyExternalValue(controlledValue ?? "");
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  React.useEffect(() => cancelDebounce, []);

  const setValue = React.useCallback(
    (next: string, immediate = false) => {
      currentValueRef.current = next;
      setLocalValue(next);
      if (valueRef) valueRef.current = next;
      cancelDebounce();
      if (immediate) {
        lastEmittedRef.current = next;
        onValueChange?.(next);
      } else if (onValueChange) {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          lastEmittedRef.current = next;
          onValueChange(next);
        }, 250);
      }
    },
    [onValueChange, valueRef],
  );

  // Auto-grow the composer up to ~10 lines.
  React.useLayoutEffect(() => {
    const node = localTextareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 260)}px`;
  }, [value]);

  const [showCommands, setShowCommands] = React.useState(false);
  const [slashIndex, setSlashIndex] = React.useState(0);
  const slashQuery = /^\/\w*$/.test(value) ? value.toLowerCase() : "";
  const filteredSlashModes = slashQuery
    ? SLASH_MODES.filter((item) => item.cmd.startsWith(slashQuery))
    : SLASH_MODES;

  React.useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery, showCommands]);

  const selectSlashMode = (item: (typeof SLASH_MODES)[number]) => {
    onLearningModeChange(item.mode);
    const rest = currentValueRef.current.replace(/^\/\w*\s*/, "");
    setValue(`${item.cmd} ${rest}`);
    setShowCommands(false);
    localTextareaRef.current?.focus();
  };
  const [uncontrolledModelPickerOpen, setUncontrolledModelPickerOpen] = React.useState(false);
  const modelPickerOpen =
    controlledModelPickerOpen !== undefined
      ? controlledModelPickerOpen
      : uncontrolledModelPickerOpen;
  const setModelPickerOpen = React.useCallback(
    (next: boolean) => {
      if (controlledModelPickerOpen === undefined) setUncontrolledModelPickerOpen(next);
      onModelPickerOpenChange?.(next);
    },
    [controlledModelPickerOpen, onModelPickerOpenChange],
  );
  const [attachments, setAttachments] = React.useState<AcpAttachment[]>([]);
  const [attachmentError, setAttachmentError] = React.useState("");
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const selectedModelLabel =
    formatModelLabel(agentId, model, models) || "Default model";

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setAttachmentError("");
    const selected = Array.from(files);
    const availableSlots = 4 - attachments.length;
    if (selected.length > availableSlots) {
      setAttachmentError("Attach up to 4 files per turn.");
      return;
    }

    const next: AcpAttachment[] = [];
    let aggregateBytes = attachments.reduce((sum, item) => sum + item.size, 0);
    for (const file of selected) {
      const isImage = file.type.startsWith("image/");
      const isPdf = file.type === "application/pdf";
      const isText =
        file.type.startsWith("text/") ||
        /\.(txt|md|markdown|json|csv|yaml|yml|xml|html|css|js|jsx|ts|tsx|py|go|rs|java|c|cpp|h|sql)$/i.test(file.name);
      if (!isImage && !isPdf && !isText) {
        setAttachmentError("Use images, PDFs, text, markdown, code, or data files.");
        return;
      }
      const fileLimit = isPdf ? 8 * 1024 * 1024 : isImage ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
      if (file.size > fileLimit) {
        setAttachmentError(`${file.name} exceeds its ${Math.round(fileLimit / 1024 / 1024)} MB limit.`);
        return;
      }
      aggregateBytes += file.size;
      if (aggregateBytes > 12 * 1024 * 1024) {
        setAttachmentError("Attachments are limited to 12 MB per turn.");
        return;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read file"));
        reader.readAsDataURL(file);
      });
      const comma = dataUrl.indexOf(",");
      next.push({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      });
    }
    setAttachments((current) => [...current, ...next]);
  };

  const handleSend = () => {
    const trimmed = value.trim();
    const usableAttachments = capabilities.supportsAttachments ? attachments : undefined;
    if (!trimmed && (usableAttachments?.length ?? 0) === 0) return;
    if (isStreaming) {
      if (!onQueue) return;
      onQueue(trimmed || "Review the attached files.", usableAttachments);
      setValue("", true);
      setAttachments([]);
      setAttachmentError("");
      setShowCommands(false);
      return;
    }
    onSubmit(trimmed || "Review the attached files.", usableAttachments);
    setValue("", true);
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
  };

  const handleSteer = () => {
    const trimmed = value.trim();
    const usableAttachments = capabilities.supportsAttachments ? attachments : undefined;
    if (!isStreaming || !onSteer) return;
    if (!trimmed && (usableAttachments?.length ?? 0) === 0) return;
    onSteer(trimmed || "Review the attached files.", usableAttachments);
    setValue("", true);
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
  };

  const placeholder = isStreaming
    ? "Turn running — Enter queues a follow-up, ⌘/Ctrl+Enter steers now…"
    : learningMode === "quiz"
      ? "Name a topic or paste a concept to be quizzed on…"
      : learningMode === "code"
        ? "Describe a snippet, bug, or exercise to work through…"
        : learningMode === "plan"
          ? "What do you want a dependency-ordered study roadmap for?"
          : learningMode === "feynman"
            ? "What concept should you explain back in plain words?"
            : "What concept, paper, or codebase do you want to understand?";

  return (
    <>
      <div
        data-learning-mode={learningMode}
        className="composer-mode-anchor rounded-2xl shadow-sm border border-line bg-panel transition-colors focus-within:border-line-strong"
      >
        {showCommands && filteredSlashModes.length > 0 && (
          <div className="border-b border-line px-2 py-1.5">
            <div role="listbox" aria-label="Learning modes" className="flex flex-wrap gap-1">
              {filteredSlashModes.map((item, index) => (
                <button
                  key={item.cmd}
                  type="button"
                  role="option"
                  aria-selected={index === slashIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSlashIndex(index)}
                  onClick={() => selectSlashMode(item)}
                  className={cn(
                    "inline-flex items-baseline gap-1.5 rounded px-1.5 py-1 text-xs transition-colors hover:bg-panel-2",
                    index === slashIndex && "bg-panel-2",
                  )}
                >
                  <span className="font-mono font-medium text-brand">{item.cmd}</span>
                  <span className="text-[11px] text-dim">{item.hint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <textarea
          ref={setTextareaRef}
          aria-label="Study prompt"
          rows={2}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            setValue(next);
            if (/^\/\w*$/.test(next)) setShowCommands(true);
            else if (!next.startsWith("/")) setShowCommands(false);
          }}
          onBlur={() => setShowCommands(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (showCommands && filteredSlashModes.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const delta = e.key === "ArrowDown" ? 1 : -1;
                setSlashIndex(
                  (i) => (i + delta + filteredSlashModes.length) % filteredSlashModes.length,
                );
                return;
              }
              if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
                e.preventDefault();
                selectSlashMode(filteredSlashModes[slashIndex] ?? filteredSlashModes[0]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setShowCommands(false);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (isStreaming && (e.metaKey || e.ctrlKey)) {
                handleSteer();
              } else {
                handleSend();
              }
            }
          }}
          placeholder={placeholder}
          className="max-h-[260px] w-full resize-none overflow-y-auto bg-transparent px-3.5 py-3 text-[14px] leading-relaxed text-ink outline-none placeholder:text-dim"
        />

        {(attachments.length > 0 || attachmentError || queuedPrompt) && (
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2">
            {queuedPrompt && (
              <span className="inline-flex max-w-[280px] items-center gap-1.5 rounded-md border border-brand/30 bg-brand-soft px-2 py-1 text-[10.5px] text-ink">
                <span className="truncate" title={queuedPrompt}>
                  Queued: {queuedPrompt}
                </span>
                {onClearQueued && (
                  <button
                    type="button"
                    onClick={onClearQueued}
                    className="shrink-0 text-dim hover:text-ink"
                    aria-label="Clear queued prompt"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            )}
            {attachments.map((attachment, index) => (
              <span
                key={`${attachment.name}-${index}`}
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[10.5px] text-dim"
              >
                <Paperclip className="h-3 w-3 shrink-0" />
                <span className="truncate" title={attachment.name}>{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))}
                  className="shrink-0 text-dim hover:text-ink"
                  aria-label={`Remove ${attachment.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {attachmentError && (
              <span className="text-[11px] text-danger">{attachmentError}</span>
            )}
          </div>
        )}

        <div className="flex flex-nowrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {capabilities.supportsAttachments && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.txt,.md,.markdown,.json,.csv,.yaml,.yml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.c,.cpp,.h,.sql"
                  onChange={(event) => {
                    void addFiles(event.target.files);
                    event.currentTarget.value = "";
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                  aria-label="Attach files"
                  title="Attach images or documents (12 MB per turn)"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            {compactNewThread ? (
              <div className="flex flex-wrap items-center gap-1 max-sm:gap-0">
                {SLASH_MODES.map((item) => {
                  const active = learningMode === item.mode;
                  return (
                    <button
                      key={item.cmd}
                      type="button"
                      title={item.hint}
                      aria-pressed={active}
                      onClick={() => onLearningModeChange(item.mode)}
                      className={cn(
                        "inline-flex h-7 shrink-0 items-center rounded-md px-2 font-mono text-[11.5px] max-sm:px-1 max-sm:text-[10.5px] transition-colors",
                        active
                          ? "bg-brand-soft font-medium text-brand"
                          : "text-dim hover:bg-panel-2 hover:text-ink",
                      )}
                    >
                      {item.cmd}
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                {/* Learning mode — the work comes first */}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowCommands((s) => !s)}
                  className="inline-flex h-7 shrink-0 items-center rounded-md px-2 font-mono text-[11.5px] font-medium transition-colors hover:bg-panel-2"
                  title={`Learning mode: /${learningMode}`}
                  style={{ color: "var(--mode-accent)" }}
                >
                  /{learningMode}
                </button>

                <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-line" />

                {/* Session mode */}
                <ToolbarSelect
                  ariaLabel="ACP session mode"
                  value={sessionMode}
                  options={SESSION_MODE_OPTIONS}
                  onValueChange={onSessionModeChange}
                />
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
                type="button"
                onClick={() => setModelPickerOpen(true)}
                aria-label={`Choose model, currently ${selectedModelLabel}`}
                title={`${ACP_AGENTS[agentId].label} — ${selectedModelLabel} (⌘/Ctrl+M)`}
                className={cn(compactNewThread && "max-lg:hidden", "inline-flex h-7 min-w-0 max-w-[104px] sm:max-w-[150px] shrink items-center gap-1.5 rounded-md px-2 text-[11.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-strong")}
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    modelsLoading ? "bg-brand animate-pulse" : modelsLive ? "bg-ok" : "bg-dim/50",
                  )}
                />
                <span className="truncate font-mono">{selectedModelLabel}</span>
                {capabilities.supportsEffort && effort && effort !== "default" && (
                  <span className="hidden shrink-0 font-mono text-[10.5px] text-dim/70 sm:inline">
                    {effort}
                  </span>
                )}
                <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
              </button>

            {isStreaming && onStop ? (
              <>
                {(value.trim().length > 0 || attachments.length > 0) && onQueue && (
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={handleSend}
                    aria-label="Queue follow-up"
                    title="Queue follow-up (Enter)"
                    className="h-9 w-9 rounded-full border-line bg-panel-2 text-ink hover:bg-panel"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                )}
                {(value.trim().length > 0 || attachments.length > 0) && onSteer && (
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={handleSteer}
                    aria-label="Steer current turn"
                    title="Steer now — interrupt current turn (⌘/Ctrl+Enter)"
                    className="h-9 w-9 rounded-full border-line bg-panel-2 text-ink hover:bg-panel"
                  >
                    <Zap className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="outline"
                  onClick={onStop}
                  aria-label="Stop generation"
                  title="Stop"
                  className="h-9 w-9 shrink-0 rounded-full border-line bg-panel-2 text-ink hover:bg-panel"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </Button>
              </>
            ) : (
              <Button
                size="icon"
                variant="default"
                onClick={handleSend}
                disabled={(!value.trim() && attachments.length === 0) || isStreaming}
                aria-label="Send prompt"
                title="Send (Enter)"
                className="h-9 w-9 shrink-0 rounded-full bg-ink text-canvas hover:bg-ink/90 disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Two-pane Runtime & Model Picker */}
      <ModelPickerDialog
        open={modelPickerOpen}
        onOpenChange={setModelPickerOpen}
        agentId={agentId}
        onSelectAgent={onAgentChange}
        model={model}
        onSelectModel={(targetAgent, nextModel) => {
          if (onSelectModelForAgent) {
            onSelectModelForAgent(targetAgent, nextModel);
          } else {
            onModelChange?.(nextModel);
          }
        }}
        effort={effort}
        onSelectEffort={(targetAgent, nextEffort) => {
          if (onSelectEffortForAgent) {
            onSelectEffortForAgent(targetAgent, nextEffort);
          } else {
            onEffortChange?.(nextEffort);
          }
        }}
        fallbackModels={models}
        fallbackModelsLive={modelsLive}
        fallbackEfforts={efforts}
        agentStatuses={agentStatuses}
        agentSessions={agentSessions}
        selectedModels={selectedModels}
        selectedEfforts={selectedEfforts}
        probeErrors={probeErrors}
        probingAgent={probingAgent}
        onRecheck={onRecheck}
        onCopyCommand={onCopyCommand}
        onOpenSettings={onOpenSettings}
      />
    </>
  );
}
