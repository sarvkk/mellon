"use client";

import * as React from "react";
import { Select } from "@base-ui/react/select";
import { ArrowUp, Check, ChevronDown, Paperclip, Slash, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpConfigOptionValue,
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

const SESSION_MODE_OPTIONS: { value: AcpSessionMode; label: string; hint: string }[] = [
  { value: "plan", label: "plan mode", hint: "Plan and discuss first" },
  { value: "default", label: "default mode", hint: "Standard interactive turn" },
  { value: "accept-edits", label: "accept edits", hint: "Auto-apply file edits" },
];

function ToolbarSelect<T extends string>({
  ariaLabel,
  value,
  options,
  onValueChange,
  variant = "subtle",
}: {
  ariaLabel: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onValueChange: (value: T) => void;
  variant?: "pill" | "subtle";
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
        className={cn(
          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-strong",
          variant === "pill"
            ? "bg-panel-2 font-medium text-ink hover:bg-panel-2/80"
            : "text-dim hover:bg-panel-2 hover:text-ink",
        )}
      >
        <Select.Value>{selected?.label ?? value}</Select.Value>
        <ChevronDown className="h-3 w-3 shrink-0 text-dim" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner side="top" align="start" sideOffset={6} className="z-50">
          <Select.Popup className="min-w-[170px] overflow-hidden rounded-lg border border-line bg-panel p-1 text-ink shadow-xl outline-none data-[starting-style]:opacity-0 data-[starting-style]:translate-y-1 data-[ending-style]:opacity-0 transition-[opacity,transform] duration-150">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-xs text-ink outline-none transition-colors data-[highlighted]:bg-panel-2 data-[selected]:font-medium"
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
            ))}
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
}) {
  const [value, setLocalValue] = React.useState(controlledValue ?? "");
  const debounceTimerRef = React.useRef<number | null>(null);
  const lastEmittedRef = React.useRef<string>(controlledValue ?? "");

  // Sync only when parent explicitly changes value (track switch, draft load, prefill, clear).
  React.useEffect(() => {
    if (controlledValue === undefined) return;
    if (controlledValue === lastEmittedRef.current) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    lastEmittedRef.current = controlledValue;
    setLocalValue(controlledValue);
    if (valueRef) valueRef.current = controlledValue;
  }, [controlledValue, valueRef]);

  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const setValue = React.useCallback(
    (next: string | ((prev: string) => string), immediate = false) => {
      setLocalValue((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        if (valueRef) valueRef.current = resolved;
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        if (immediate) {
          lastEmittedRef.current = resolved;
          onValueChange?.(resolved);
        } else if (onValueChange) {
          debounceTimerRef.current = window.setTimeout(() => {
            debounceTimerRef.current = null;
            lastEmittedRef.current = resolved;
            onValueChange(resolved);
          }, 250);
        }
        return resolved;
      });
    },
    [onValueChange, valueRef],
  );
  const [showCommands, setShowCommands] = React.useState(false);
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

  const selectedModelOption =
    models.find((m) => m.value === model) ?? models[0];
  const selectedModelLabel =
    selectedModelOption?.name || model || "Default model";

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
    if ((!trimmed && attachments.length === 0) || isStreaming) return;
    onSubmit(trimmed || "Review the attached files.", attachments);
    setValue("", true);
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
  };

  return (
    <>
      <div className="rounded-lg border border-line bg-panel transition-colors focus-within:border-line-strong">
        {showCommands && (
          <div className="border-b border-line px-2 py-1.5">
            <div className="flex flex-wrap gap-1">
              {SLASH_MODES.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => {
                    onLearningModeChange(item.mode);
                    setValue((v) => `${item.cmd} ${v.replace(/^\/\w+\s*/, "")}`);
                    setShowCommands(false);
                  }}
                  className="inline-flex items-baseline gap-1.5 rounded px-1.5 py-1 text-xs transition-colors hover:bg-panel-2"
                >
                  <span className="font-mono font-medium text-brand">{item.cmd}</span>
                  <span className="text-[11px] text-dim">{item.hint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (e.target.value.startsWith("/")) setShowCommands(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={`Ask ${ACP_AGENTS[agentId].shortLabel} to explain a concept, walk through code, or quiz you…`}
          className="w-full resize-none bg-transparent px-3.5 py-3 text-[14px] leading-relaxed text-ink outline-none placeholder:text-dim"
        />

        {(attachments.length > 0 || attachmentError) && (
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2">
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

        <div className="flex flex-nowrap items-center justify-between gap-2 border-t border-line px-2.5 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
            {/* Runtime switcher */}
            <ToolbarSelect
              ariaLabel="Runtime"
              value={agentId}
              variant="pill"
              options={ACP_AGENT_IDS.map((id) => ({
                value: id,
                label: ACP_AGENTS[id].shortLabel,
              }))}
              onValueChange={onAgentChange}
            />

            <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-line" />

            {/* Searchable runtime-scoped Model picker (T3 Code style) */}
            {models.length > 0 && onModelChange && (
              <button
                type="button"
                onClick={() => setModelPickerOpen(true)}
                title={`${ACP_AGENTS[agentId].shortLabel} model: ${selectedModelLabel}`}
                className="inline-flex h-7 min-w-0 max-w-[175px] shrink items-center gap-1 rounded px-2 text-xs text-ink transition-colors hover:bg-panel-2"
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    modelsLoading ? "bg-brand animate-pulse" : modelsLive ? "bg-ok" : "bg-dim/50",
                  )}
                />
                <span className="truncate">{selectedModelLabel}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-dim" />
              </button>
            )}

            {/* Reasoning effort selector */}
            {efforts.length > 0 && onEffortChange && (
              <ToolbarSelect
                ariaLabel="Reasoning effort"
                value={effort || efforts[0]?.value || "default"}
                options={efforts.map((opt) => ({
                  value: opt.value,
                  label: opt.name,
                }))}
                onValueChange={onEffortChange}
              />
            )}

            {/* Session mode */}
            <ToolbarSelect
              ariaLabel="ACP session mode"
              value={sessionMode}
              options={SESSION_MODE_OPTIONS}
              onValueChange={onSessionModeChange}
            />

            <button
              type="button"
              onClick={() => setShowCommands((s) => !s)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded px-1.5 font-mono text-xs text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <Slash className="h-3 w-3" />
              <span>{learningMode}</span>
            </button>
          </div>

          {isStreaming && onStop ? (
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

      {/* Searchable Runtime -> Model Picker Dialog */}
      <CommandDialog
        open={modelPickerOpen}
        onOpenChange={setModelPickerOpen}
        title={`${ACP_AGENTS[agentId].shortLabel} models`}
        description="Choose a runtime and model for the next turn."
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="inline-flex flex-wrap items-center gap-1">
            {ACP_AGENT_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onAgentChange(id)}
                className={cn(
                  "rounded px-2 py-1 text-xs transition-colors",
                  agentId === id
                    ? "bg-panel-2 font-medium text-ink"
                    : "text-dim hover:text-ink",
                )}
              >
                {ACP_AGENTS[id].shortLabel}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] text-dim">
            {modelsLoading ? "Probing…" : modelsLive ? `${models.length} live` : `${models.length} preset`}
          </span>
        </div>

        <Command>
          <CommandInput placeholder={`Filter ${ACP_AGENTS[agentId].shortLabel} models…`} />
          <CommandList>
            <CommandEmpty>No matching models for {ACP_AGENTS[agentId].shortLabel}.</CommandEmpty>
            <CommandGroup heading={`Available in ${ACP_AGENTS[agentId].shortLabel}`}>
              {models.map((opt) => {
                const isSelected = (model || models[0]?.value) === opt.value;
                return (
                  <CommandItem
                    key={`${agentId}:${opt.value}`}
                    value={`${agentId} ${opt.name} ${opt.value} ${opt.description ?? ""}`}
                    onSelect={() => {
                      onModelChange?.(opt.value);
                      setModelPickerOpen(false);
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-ink">{opt.name}</div>
                        <div className="truncate font-mono text-[11px] text-dim">
                          {opt.value}
                          {opt.description ? ` · ${opt.description}` : ""}
                        </div>
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
