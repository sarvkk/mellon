"use client";

import * as React from "react";
import { CodexQuotaGuard } from "./CodexQuotaGuard";
import { EconomyModeBanner } from "./EconomyModeBanner";
import dynamic from "next/dynamic";
import { Menu } from "@base-ui/react/menu";
import { StudyModePicker } from "@/components/harness/workspace/StudyModePicker";
import { Select } from "@base-ui/react/select";
import {
  AlertTriangle,
  Archive,
  ArrowUp,
  Check,
  ChevronDown,
  FolderPlus,
  Paperclip,
  Pencil,
  Square,
  X,
  Zap,
} from "lucide-react";
import { formatModelLabel } from "@/lib/acp/model-label";
import {
  openImageAnnotator,
  subscribeAnnotatedImageDelivery,
} from "@/lib/image-annotator-bus";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const AddProjectDialog = dynamic(
  () => import("@/components/harness/sidebar/AddProjectDialog").then(m => m.AddProjectDialog),
  { ssr: false },
);
const ModelPickerDialog = dynamic(
  () => import("@/components/harness/ModelPickerDialog").then((m) => m.ModelPickerDialog),
  { ssr: false },
);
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

import { STUDY_ACTIONS } from "@/lib/study-actions";

const SLASH_MODES = STUDY_ACTIONS.map(({ mode, hint }) => ({ mode, hint, cmd: `/${mode}` }));

const SESSION_MODE_OPTIONS: {
  value: AcpSessionMode;
  label: string;
  hint: string;
}[] = [
  { value: "plan", label: "Plan", hint: "Read-only — discuss & plan first" },
  { value: "default", label: "Default", hint: "Standard interactive turn" },
  { value: "accept-edits", label: "Accept edits", hint: "Auto-apply file edits" },
];

function formatSpeedLabel(opt: AcpConfigOptionValue): string {
  const raw = (opt.name || opt.value).trim();
  if (!raw) return opt.value;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function speedHint(opt: AcpConfigOptionValue): string | undefined {
  if (opt.description) return opt.description;
  if (opt.value === "default") return "Standard speed";
  if (opt.value === "fast") return "Faster responses (uses priority quota)";
  return undefined;
}

function ToolbarSelect<T extends string>({
  ariaLabel,
  value,
  options,
  onValueChange,
  align = "start",
  triggerClassName,
  leading,
  title,
}: {
  ariaLabel: string;
  value: T;
  options: {
    value: T;
    label: string;
    hint?: string;
  }[];
  onValueChange: (value: T) => void;
  align?: "start" | "end";
  triggerClassName?: string;
  leading?: React.ReactNode;
  title?: string;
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
        title={title}
        className={cn(
          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-dim outline-none transition-colors hover:bg-panel-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-brand",
          triggerClassName,
        )}
      >
        {leading}
        <Select.Value>{selected?.label ?? value}</Select.Value>
        <ChevronDown className="h-3 w-3 shrink-0 text-dim" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner side="top" align={align} sideOffset={6} className="z-50">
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
  speeds = [],
  speed,
  onSpeedChange,
  value: controlledValue,
  valueVersion = 0,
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
  workspaceLoading,
  resetKey,
  compactNewThread = false,
  onAddProject,
  agentStatuses,
  agentSessions,
  selectedModels,
  selectedEfforts,
  probeErrors,
  probingAgent,
  onProbeAgent,
  onRecheck,
  onCopyCommand,
  onOpenSettings,
  onSelectModelForAgent,
  onSelectEffortForAgent,
  composerNotice,
  stashedMessages = [],
  onPopStashedMessage,
  onDiscardStashedMessage,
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
  speeds?: AcpConfigOptionValue[];
  speed?: string;
  onSpeedChange?: (speed: string) => void;
  value?: string;
  /** Increment to force PromptBar to adopt `value` even if a debounced keystroke had not emitted yet. */
  valueVersion?: number;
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
  workspaceLoading?: boolean;
  /** Changing this (e.g. the active track id) resets local text, pending debounce, and attachments. */
  resetKey?: string;
  /** When true (new/empty track), hides ACP runtime/model/effort plumbing to keep focus on learning. */
  compactNewThread?: boolean;
  onAddProject?: (dirPath: string) => Promise<void>;
  agentStatuses?: AcpBinaryStatus[];
  agentSessions?: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels?: Partial<Record<AcpAgentId, string>>;
  selectedEfforts?: Partial<Record<AcpAgentId, string>>;
  probeErrors?: Partial<Record<AcpAgentId, string>>;
  probingAgent?: AcpAgentId | null;
  onProbeAgent?: (agentId: AcpAgentId) => void;
  onRecheck?: () => void;
  onCopyCommand?: (command: string) => void;
  onOpenSettings?: (agentId: AcpAgentId) => void;
  onSelectModelForAgent?: (agentId: AcpAgentId, model: string) => void;
  onSelectEffortForAgent?: (agentId: AcpAgentId, effort: string) => void;
  composerNotice?: {
    blocksSend?: boolean;
    tone: "warn" | "danger";
    label: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null;
  stashedMessages?: string[];
  onPopStashedMessage?: (index: number) => void;
  onDiscardStashedMessage?: (index: number) => void;
}) {
  const capabilities = ACP_AGENTS[agentId].capabilities;
  const [stashExpanded, setStashExpanded] = React.useState(false);
  const [projectOpen, setProjectOpen] = React.useState(false);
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

  // Sync whenever parent explicitly changes value (draft load, prefill, clear, stash/pop).
  const lastValueVersionRef = React.useRef(valueVersion);
  React.useEffect(() => {
    if (controlledValue === undefined) return;
    const forced = valueVersion !== lastValueVersionRef.current;
    lastValueVersionRef.current = valueVersion;
    if (!forced && controlledValue === lastEmittedRef.current) return;
    applyExternalValue(controlledValue);
  }, [controlledValue, valueVersion, applyExternalValue]);

  // Hard reset on track switch so a pending debounce can never leak text into another track.
  const lastResetKeyRef = React.useRef(resetKey);
  React.useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    applyExternalValue(controlledValue ?? "");
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
    setStashExpanded(false);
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

  // Auto-grow the composer up to ~10 lines without unnecessary reflows for empty values.
  React.useLayoutEffect(() => {
    const node = localTextareaRef.current;
    if (!node) return;
    if (!value) {
      node.style.height = "";
      return;
    }
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 260)}px`;
  }, [value]);

  const [draggingFiles, setDraggingFiles] = React.useState(false);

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
  const attachmentsRef = React.useRef<AcpAttachment[]>([]);
  React.useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);
  const [attachmentError, setAttachmentError] = React.useState("");
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const removeAttachment = (index: number) => {
    setAttachments((current) => current.filter((_, i) => i !== index));
  };

  const editImageAttachment = (attachment: AcpAttachment, index: number) => {
    const opened = openImageAnnotator({
      src: `data:${attachment.mimeType};base64,${attachment.data}`,
      alt: attachment.name,
      filename: attachment.name,
      replaceAttachmentIndex: index,
    });
    if (!opened) setAttachmentError("Could not open the image editor.");
  };

  const resolvedModelLabel = formatModelLabel(agentId, model, models) || "Default model";
  const selectedModelLabel = compactNewThread && !selectedModels?.[agentId] ? "Auto" : resolvedModelLabel;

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

  React.useEffect(() => {
    return subscribeAnnotatedImageDelivery(
      ({ attachment, note, mode, replaceAttachmentIndex }) => {
        if (!capabilities.supportsAttachments) {
          setAttachmentError(`${ACP_AGENTS[agentId].shortLabel} does not support image attachments.`);
          return;
        }

        const targetIndex =
          replaceAttachmentIndex !== undefined &&
          replaceAttachmentIndex >= 0 &&
          replaceAttachmentIndex < attachmentsRef.current.length
            ? replaceAttachmentIndex
            : undefined;

        if (targetIndex !== undefined) {
          if (attachment.size > 5 * 1024 * 1024) {
            setAttachmentError("Edited image exceeds the 5 MB attachment limit.");
            return;
          }
          const next = attachmentsRef.current.map((item, i) =>
            i === targetIndex ? attachment : item,
          );
          attachmentsRef.current = next;
          setAttachments(next);
          setAttachmentError("");
          if (mode === "send") {
            const promptText = note?.trim() || "Please look at my annotations on this image.";
            attachmentsRef.current = [];
            setAttachments([]);
            if (isStreaming) {
              onQueue?.(promptText, next);
            } else {
              onSubmit(promptText, next);
            }
          }
          window.requestAnimationFrame(() => localTextareaRef.current?.focus());
          return;
        }

        if (mode === "send") {
          const promptText = note?.trim() || "Please look at my annotations on this image.";
          if (isStreaming) {
            onQueue?.(promptText, [attachment]);
          } else {
            onSubmit(promptText, [attachment]);
          }
          return;
        }

        setAttachmentError("");
        setAttachments((current) => {
          if (current.length >= 4) {
            setAttachmentError("Attach up to 4 files per turn.");
            return current;
          }
          const totalBytes = current.reduce((sum, item) => sum + item.size, 0) + attachment.size;
          if (totalBytes > 12 * 1024 * 1024) {
            setAttachmentError("Attachments are limited to 12 MB per turn.");
            return current;
          }
          const next = [...current, attachment];
          attachmentsRef.current = next;
          return next;
        });
        if (note?.trim()) {
          const existing = currentValueRef.current.trim();
          setValue(existing ? `${existing}\n${note.trim()}` : note.trim(), true);
        }
        window.requestAnimationFrame(() => localTextareaRef.current?.focus());
      },
    );
  }, [agentId, capabilities.supportsAttachments, isStreaming, onQueue, onSubmit, setValue]);

  const submitComposer = (submit: typeof onSubmit | undefined) => {
    if (!submit) return;
    if (!isStreaming && composerNotice?.blocksSend) {
      composerNotice.onAction?.();
      return;
    }
    const trimmed = value.trim();
    const usableAttachments = capabilities.supportsAttachments ? attachments : undefined;
    if (!trimmed && (usableAttachments?.length ?? 0) === 0) return;
    submit(trimmed || "Review the attached files.", usableAttachments);
    setValue("", true);
    setAttachments([]);
    setAttachmentError("");
    setShowCommands(false);
  };

  const handleSend = () => submitComposer(isStreaming ? onQueue : onSubmit);
  const handleSteer = () => {
    if (isStreaming) submitComposer(onSteer);
  };

  const placeholder = isStreaming
    ? "Turn running — Enter queues a follow-up, ⌘/Ctrl+Enter steers now…"
    : learningMode === "quiz"
      ? "Name a topic or paste a concept to be quizzed on…"
      : learningMode === "code"
        ? "Describe a snippet, bug, or exercise to work through…"
        : learningMode === "plan"
          ? "What would you like to learn step by step?"
          : learningMode === "feynman"
            ? "What concept should you explain back in plain words?"
            : learningMode === "crucible"
              ? "What problem would you like to solve from scratch?"
              : compactNewThread ? "Ask a question or paste a passage…" : "What concept, paper, or codebase do you want to understand?";

  return (
    <>
      {agentId === "codex" && <CodexQuotaGuard streaming={isStreaming} />}
      <EconomyModeBanner />
      {stashedMessages.length > 0 && (
        <div className="mb-1.5 rounded-xl border border-line bg-panel/80 px-2.5 py-1.5 text-[11.5px]">
          <div className="flex items-center gap-2">
            <Archive className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
            {stashedMessages.length === 1 ? (
              <button
                type="button"
                onClick={() => onPopStashedMessage?.(0)}
                title="Click or press Ctrl+S on an empty box to restore"
                className="min-w-0 flex-1 truncate text-left text-dim transition-colors hover:text-ink"
              >
                <span className="font-medium text-ink">Stashed:</span>{" "}
                {stashedMessages[0]}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStashExpanded((open) => !open)}
                className="min-w-0 flex-1 truncate text-left text-dim transition-colors hover:text-ink"
              >
                <span className="font-medium text-ink">{stashedMessages.length} stashed</span>
                {" · "}
                {stashedMessages[stashedMessages.length - 1]}
              </button>
            )}
            <button
              type="button"
              onClick={() => onPopStashedMessage?.(stashedMessages.length - 1)}
              className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-soft"
            >
              Pop
            </button>
            <button
              type="button"
              onClick={() => onDiscardStashedMessage?.(stashedMessages.length - 1)}
              aria-label="Discard latest stashed message"
              className="shrink-0 rounded p-0.5 text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          {stashExpanded && stashedMessages.length > 1 && (
            <div className="mt-1.5 space-y-1 border-t border-line pt-1.5">
              {stashedMessages.map((msg, idx) => (
                <div key={`${idx}-${msg.slice(0, 16)}`} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onPopStashedMessage?.(idx);
                      setStashExpanded(false);
                    }}
                    className="min-w-0 flex-1 truncate text-left text-dim transition-colors hover:text-ink"
                  >
                    {msg}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDiscardStashedMessage?.(idx)}
                    aria-label="Discard stashed message"
                    className="shrink-0 rounded p-0.5 text-dim transition-colors hover:bg-panel-2 hover:text-danger"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        data-learning-mode={learningMode}
        onDragOver={(e) => {
          if (!capabilities.supportsAttachments) return;
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            if (!draggingFiles) setDraggingFiles(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDraggingFiles(false);
          }
        }}
        onDrop={(e) => {
          if (!capabilities.supportsAttachments) return;
          e.preventDefault();
          setDraggingFiles(false);
          if (e.dataTransfer.files?.length) {
            void addFiles(e.dataTransfer.files);
          }
        }}
        data-tour="prompt"
        className={cn(
          "composer-mode-anchor rounded-2xl border border-line bg-panel shadow-sm transition-colors duration-150 ease-out",
          draggingFiles && "border-brand ring-2 ring-brand/30",
        )}
      >
        {composerNotice && (
          <div
            role="status"
            className={cn(
              "flex items-center justify-between gap-2 rounded-t-[15px] border-b border-line px-3 py-1.5 text-[11.5px]",
              composerNotice.tone === "danger"
                ? "bg-danger/10 text-danger"
                : "bg-warning/10 text-warning",
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words">{composerNotice.label}</span>
            </span>
            {composerNotice.actionLabel && composerNotice.onAction && (
              <button
                type="button"
                onClick={composerNotice.onAction}
                className="shrink-0 rounded px-1.5 py-0.5 font-medium underline-offset-2 hover:underline"
              >
                {composerNotice.actionLabel}
              </button>
            )}
          </div>
        )}

        {showCommands && filteredSlashModes.length > 0 && (
          <div className="border-b border-line px-2 py-1.5">
            <div role="listbox" aria-label="Learning modes" className="flex flex-wrap gap-1">
              {filteredSlashModes.map((item, index) => (
                <button
                  key={item.cmd}
                  data-learning-mode={item.mode}
                  type="button"
                  role="option"
                  aria-selected={index === slashIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setSlashIndex(index)}
                  onClick={() => selectSlashMode(item)}
                  className={cn(
                    "inline-flex items-baseline gap-1.5 rounded px-1.5 py-1 text-xs transition-colors hover:bg-panel-2",
                    index === slashIndex && "bg-mode-soft",
                  )}
                >
                  <span className="font-mono font-medium text-mode">{item.cmd}</span>
                  <span className="text-[11px] text-dim">{item.hint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap items-start gap-2 px-3 pt-3">
            {attachments.map((attachment, index) => {
              const isImage = attachment.mimeType.startsWith("image/");
              if (isImage) {
                const src = `data:${attachment.mimeType};base64,${attachment.data}`;
                return (
                  <div
                    key={`${attachment.name}-${index}-${attachment.size}`}
                    className="group/thumb relative h-16 w-16 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => editImageAttachment(attachment, index)}
                      aria-label={`Edit ${attachment.name}`}
                      title={`Click to edit ${attachment.name}`}
                      className="block h-full w-full cursor-zoom-in overflow-hidden rounded-lg border border-line/80 bg-panel outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      <img
                        src={src}
                        alt={attachment.name}
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-canvas/45 opacity-0 transition-opacity duration-150 group-hover/thumb:opacity-100">
                        <Pencil className="h-4 w-4 text-ink" aria-hidden="true" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAttachment(index)}
                      aria-label={`Remove ${attachment.name}`}
                      title="Remove"
                      className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-md bg-canvas/80 text-ink shadow-sm transition-colors hover:bg-panel-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              }
              return (
                <span
                  key={`${attachment.name}-${index}`}
                  className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[10.5px] text-dim"
                >
                  <Paperclip className="h-3 w-3 shrink-0" />
                  <span className="truncate" title={attachment.name}>
                    {attachment.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(index)}
                    className="shrink-0 text-dim hover:text-ink"
                    aria-label={`Remove ${attachment.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <textarea
          ref={setTextareaRef}
          disabled={workspaceLoading}
          aria-label="Study prompt"
          rows={2}
          value={value}
          onPaste={(e) => {
            if (!capabilities.supportsAttachments) return;
            const files = e.clipboardData?.files;
            if (files && files.length > 0) {
              e.preventDefault();
              void addFiles(files);
            }
          }}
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
          className="max-h-[260px] w-full resize-none overflow-y-auto bg-transparent px-3.5 py-3 text-[14px] leading-relaxed text-ink outline-hidden placeholder:text-dim"
        />

        {(attachmentError || queuedPrompt) && (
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
            {attachmentError && (
              <span className="text-[11px] text-danger">{attachmentError}</span>
            )}
          </div>
        )}

        <div className="@container flex flex-nowrap items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {capabilities.supportsAttachments && (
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
            )}
            {(capabilities.supportsAttachments || onAddProject) && (
              <Menu.Root>
                <Menu.Trigger aria-label="Attachments and projects" title="Attachments and projects"
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-dim hover:bg-panel-2 hover:text-ink">
                  <Paperclip className="size-4" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner side="top" align="start" sideOffset={6} className="z-50">
                    <Menu.Popup className="min-w-48 rounded-lg border border-line bg-panel p-1 text-sm text-ink shadow-lg outline-none">
                      {capabilities.supportsAttachments && (
                        <Menu.Item onClick={() => fileInputRef.current?.click()}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 outline-none data-[highlighted]:bg-panel-2">
                          <Paperclip className="size-4 text-dim" />Attach files
                        </Menu.Item>
                      )}
                      {onAddProject && (
                        <Menu.Item onClick={() => setProjectOpen(true)}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 outline-none data-[highlighted]:bg-panel-2">
                          <FolderPlus className="size-4 text-dim" />Link a project folder
                        </Menu.Item>
                      )}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            )}
            {compactNewThread ? (
              <StudyModePicker learningMode={learningMode} setLearningMode={onLearningModeChange} />
            ) : (
              <>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowCommands((s) => !s)}
                  data-tour="mode"
                  className="inline-flex h-7 shrink-0 items-center rounded-md px-2 font-mono text-[11.5px] font-medium text-mode transition-colors hover:bg-mode-soft"
                  title={`Learning mode: /${learningMode} (click to switch)`}
                >
                  <span key={learningMode} className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 duration-150 ease-out">/{learningMode}</span>
                </button>

                <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-line" />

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
                data-tour="model"
                aria-label={`Choose model, currently ${selectedModelLabel}`}
                title={`${ACP_AGENTS[agentId].label} — ${resolvedModelLabel} (⌘/Ctrl+M)`}
                className="inline-flex h-7 min-w-0 max-w-[110px] @max-[320px]:max-w-[84px] @min-[500px]:max-w-[240px] shrink items-center gap-1.5 rounded-md px-2 text-[11.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <AgentAvatar
                  agentId={agentId}
                  size="xs"
                  className="h-3.5 w-3.5 @max-[320px]:hidden [&_img]:h-3.5 [&_img]:w-3.5 [&_svg]:h-3.5 [&_svg]:w-3.5"
                />
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    composerNotice?.tone === "danger"
                      ? "bg-danger"
                      : modelsLoading
                        ? "bg-brand"
                        : modelsLive
                          ? "bg-ok"
                          : "bg-dim/50",
                  )}
                />
                <span className="truncate">{selectedModelLabel}</span>
                {capabilities.supportsEffort && effort && effort !== "default" && (
                  <span className="hidden shrink-0 text-[10.5px] text-dim sm:inline">
                    {effort}
                  </span>
                )}
                <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
              </button>

            {speeds.length > 1 && onSpeedChange && (() => {
              const resolvedSpeed =
                speed && speeds.some((o) => o.value === speed)
                  ? speed
                  : speeds.find((o) => o.value === "default")?.value ?? speeds[0].value;
              const isNonDefault = resolvedSpeed !== "default";
              return (
                <ToolbarSelect
                  ariaLabel="Speed"
                  title="Speed (service tier)"
                  align="end"
                  value={resolvedSpeed}
                  options={speeds.map((opt) => ({
                    value: opt.value,
                    label: formatSpeedLabel(opt),
                    hint: speedHint(opt),
                  }))}
                  onValueChange={onSpeedChange}
                  leading={
                    <Zap
                      aria-hidden
                      className={cn(
                        "h-3 w-3 shrink-0",
                        isNonDefault ? "text-brand" : "text-dim",
                      )}
                    />
                  }
                  triggerClassName={cn(
                    "gap-1 rounded-md border px-2 text-[11.5px] @max-[360px]:px-1.5",
                    isNonDefault
                      ? "border-line-strong bg-panel-2/70 text-ink"
                      : "border-line bg-panel text-dim hover:border-line-strong",
                  )}
                />
              );
            })()}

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
                className="h-9 w-9 shrink-0 rounded-full bg-brand text-brand-contrast hover:bg-brand/90 disabled:bg-ink disabled:text-canvas disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {projectOpen && onAddProject && (
        <AddProjectDialog open onOpenChange={setProjectOpen} onAddProject={onAddProject} />
      )}
      {modelPickerOpen && (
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
          onProbeAgent={onProbeAgent}
          onRecheck={onRecheck}
          onCopyCommand={onCopyCommand}
          onOpenSettings={onOpenSettings}
        />
      )}
    </>
  );
}
