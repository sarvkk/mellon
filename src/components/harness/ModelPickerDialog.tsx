"use client";

import * as React from "react";
import { Command as CommandPrimitive } from "cmdk";
import {
  Check,
  Copy,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Terminal,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { cn } from "@/lib/utils";
import {
  ACP_AGENTS,
  ACP_CLI_AGENT_IDS,
  DEFAULT_EFFORT_OPTIONS,
  DEFAULT_MODELS_BY_AGENT,
  contextLimitForModel,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
  type AcpSessionInfo,
} from "@/lib/acp/protocol";

const HTTP_RUNTIME_IDS: AcpAgentId[] = ["local", "api"];

function formatContextBadge(agentId: AcpAgentId, modelId: string): string {
  const tokens = contextLimitForModel(agentId, modelId);
  if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M`;
  return `${Math.round(tokens / 1_000)}k`;
}

function splitProviderPrefix(opt: AcpConfigOptionValue): {
  provider: string | null;
  displayName: string;
} {
  const raw = opt.value || "";
  const slashIdx = raw.indexOf("/");
  if (slashIdx > 0 && slashIdx < raw.length - 1) {
    const prefix = raw.slice(0, slashIdx);
    // Avoid duplicating provider if the name already mentions it in parens
    return { provider: prefix, displayName: opt.name || raw.slice(slashIdx + 1) };
  }
  return { provider: null, displayName: opt.name || raw };
}

function liveModelsFor(info?: AcpSessionInfo): AcpConfigOptionValue[] {
  const opt = info?.configOptions.find((c) => c.id === "model" || c.category === "model");
  return opt?.options ?? [];
}

function liveEffortsFor(info?: AcpSessionInfo): AcpConfigOptionValue[] {
  const opt = info?.configOptions.find(
    (c) => c.id === "effort" || c.category === "thought_level" || c.category === "effort",
  );
  return opt?.options ?? [];
}

function effortLabelShort(value: string, name?: string): string {
  const clean = (name || value).trim();
  if (/^default/i.test(clean)) return "Default";
  return clean;
}

export interface ModelPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: AcpAgentId;
  onSelectAgent: (id: AcpAgentId) => void;
  model?: string;
  onSelectModel: (agentId: AcpAgentId, model: string) => void;
  effort?: string;
  onSelectEffort: (agentId: AcpAgentId, effort: string) => void;
  /** Fallback live data for the active agent when full maps are not passed. */
  fallbackModels?: AcpConfigOptionValue[];
  fallbackModelsLive?: boolean;
  fallbackEfforts?: AcpConfigOptionValue[];
  agentStatuses?: AcpBinaryStatus[];
  agentSessions?: Partial<Record<AcpAgentId, AcpSessionInfo>>;
  selectedModels?: Partial<Record<AcpAgentId, string>>;
  selectedEfforts?: Partial<Record<AcpAgentId, string>>;
  probeErrors?: Partial<Record<AcpAgentId, string>>;
  probingAgent?: AcpAgentId | null;
  onProbeAgent?: (agentId: AcpAgentId) => void;
  onRecheck?: () => void;
  onCopyCommand?: (command: string) => void;
  onOpenSettings?: () => void;
}

export function ModelPickerDialog({
  open,
  onOpenChange,
  agentId,
  onSelectAgent,
  model,
  onSelectModel,
  effort,
  onSelectEffort,
  fallbackModels,
  fallbackModelsLive = false,
  fallbackEfforts,
  agentStatuses = [],
  agentSessions = {},
  selectedModels = {},
  selectedEfforts = {},
  probeErrors = {},
  probingAgent = null,
  onProbeAgent,
  onRecheck,
  onCopyCommand,
  onOpenSettings,
}: ModelPickerDialogProps) {
  const [browsedId, setBrowsedId] = React.useState<AcpAgentId>(agentId);
  const [search, setSearch] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setBrowsedId(agentId);
      setSearch("");
      setCopied(false);
    }
  }, [open, agentId]);

  const statusById = React.useMemo(() => {
    const map = new Map<AcpAgentId, AcpBinaryStatus>();
    for (const s of agentStatuses) map.set(s.id, s);
    return map;
  }, [agentStatuses]);

  const getRuntimeMeta = (id: AcpAgentId) => {
    const status = statusById.get(id);
    const err = probeErrors[id];
    const hasStatusList = agentStatuses.length > 0;
    const isHttp = id === "local" || id === "api";
    const isInstalled = hasStatusList ? Boolean(status?.installed) || isHttp : true;
    const needsAuth = Boolean(err) && /auth|login|sign/i.test(err ?? "");
    const live = liveModelsFor(agentSessions[id]);
    const isLive = live.length > 0 || (id === agentId && fallbackModelsLive);
    const models =
      live.length > 0
        ? live
        : id === agentId && fallbackModels && fallbackModels.length > 0
          ? fallbackModels
          : DEFAULT_MODELS_BY_AGENT[id];
    const efforts = ACP_AGENTS[id].capabilities.supportsEffort
      ? liveEffortsFor(agentSessions[id]).length > 0
        ? liveEffortsFor(agentSessions[id])
        : id === agentId && fallbackEfforts && fallbackEfforts.length > 0
          ? fallbackEfforts
          : DEFAULT_EFFORT_OPTIONS
      : [];
    const isProbing = probingAgent === id;
    const ready = isInstalled && !needsAuth;
    return { status, err, isInstalled, needsAuth, ready, isLive, models, efforts, isProbing };
  };

  const activeMeta = getRuntimeMeta(browsedId);
  const activeAgentCfg = ACP_AGENTS[browsedId];

  // Auto-probe the browsed runtime when it is installed and still showing presets.
  React.useEffect(() => {
    if (!open || !onProbeAgent) return;
    if (!activeMeta.isInstalled || activeMeta.isLive || activeMeta.isProbing) return;
    onProbeAgent(browsedId);
  }, [open, browsedId, activeMeta.isInstalled, activeMeta.isLive, activeMeta.isProbing, onProbeAgent]);
  const currentModelValue =
    selectedModels[browsedId] ||
    (browsedId === agentId ? model : undefined) ||
    activeMeta.models[0]?.value ||
    "";
  const currentEffortValue =
    selectedEfforts[browsedId] ||
    (browsedId === agentId ? effort : undefined) ||
    activeMeta.efforts[0]?.value ||
    "default";

  const copyText = (cmd: string) => {
    onCopyCommand?.(cmd);
    if (!onCopyCommand && typeof navigator !== "undefined") {
      navigator.clipboard?.writeText(cmd).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const renderRuntimeRow = (id: AcpAgentId) => {
    const cfg = ACP_AGENTS[id];
    const meta = getRuntimeMeta(id);
    const isBrowsed = browsedId === id;
    const isCurrentActive = agentId === id;

    return (
      <button
        key={id}
        type="button"
        onClick={() => {
          setBrowsedId(id);
          setSearch("");
        }}
        className={cn(
          "group relative flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          isBrowsed
            ? "bg-panel-2 text-ink"
            : "text-dim hover:bg-panel-2/60 hover:text-ink",
        )}
        aria-current={isBrowsed ? "true" : undefined}
      >
        {isBrowsed && (
          <span
            aria-hidden
            className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-brand"
          />
        )}
        <AgentAvatar agentId={id} size="xs" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "truncate text-[12.5px] leading-none",
                isBrowsed || isCurrentActive ? "font-medium text-ink" : "text-ink/85",
              )}
            >
              {cfg.shortLabel}
            </span>
            {isCurrentActive && (
              <span className="h-1 w-1 shrink-0 rounded-full bg-brand" title="Active runtime" />
            )}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[10.5px] leading-none text-dim">
            <span
              aria-hidden
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                meta.isProbing
                  ? "animate-pulse bg-brand"
                  : meta.needsAuth
                    ? "bg-danger"
                    : meta.ready && meta.isLive
                      ? "bg-ok"
                      : meta.ready
                        ? "bg-dim/60"
                        : "bg-dim/30",
              )}
            />
            <span className="truncate">
              {meta.isProbing
                ? "Checking…"
                : meta.needsAuth
                  ? "Sign in"
                  : !meta.isInstalled
                    ? "Not installed"
                    : meta.isLive
                      ? `${meta.models.length} live`
                      : `${meta.models.length} preset`}
            </span>
          </div>
        </div>
      </button>
    );
  };

  const showUnavailableCard =
    browsedId !== "local" && browsedId !== "api" && (!activeMeta.isInstalled || activeMeta.needsAuth);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogHeader className="sr-only">
        <DialogTitle>Select runtime and model</DialogTitle>
        <DialogDescription>
          Browse installed ACP runtimes, local servers, and API providers, then pick a model and reasoning effort.
        </DialogDescription>
      </DialogHeader>
      <DialogContent
        showCloseButton={false}
        className="top-[14%] flex h-[min(540px,80vh)] max-w-[720px] translate-y-0 flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink shadow-2xl ring-0 sm:max-w-[720px] sm:flex-row"
      >
        {/* Left Rail — Runtimes */}
        <aside className="flex shrink-0 flex-col border-b border-line bg-sidebar p-2.5 sm:w-[208px] sm:border-r sm:border-b-0">
          <div className="flex gap-1 overflow-x-auto pb-1 sm:flex-1 sm:flex-col sm:overflow-y-auto sm:pb-0">
            <div className="hidden px-2 pt-1 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-dim sm:block">
              ACP Agents
            </div>
            <div className="flex gap-1 sm:flex-col sm:gap-0.5">
              {ACP_CLI_AGENT_IDS.map(renderRuntimeRow)}
            </div>

            <div className="my-2 hidden border-t border-line sm:block" />
            <div className="hidden px-2 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-dim sm:block">
              Local &amp; API
            </div>
            <div className="flex gap-1 sm:flex-col sm:gap-0.5">
              {HTTP_RUNTIME_IDS.map(renderRuntimeRow)}
            </div>
          </div>

          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onOpenSettings();
              }}
              className="mt-2 hidden items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-[11.5px] text-dim transition-colors hover:border-line hover:bg-panel-2 hover:text-ink sm:flex"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Configure runtimes…</span>
            </button>
          )}
        </aside>

        {/* Right Pane — Models & Effort */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <AgentAvatar agentId={browsedId} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-[13.5px] font-semibold tracking-tight text-ink">
                    {activeAgentCfg.shortLabel}
                  </h2>
                  {activeMeta.status?.version && (
                    <span className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-dim">
                      {activeMeta.status.version}
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-dim">
                  {activeMeta.status?.path
                    ? activeMeta.status.path
                    : activeAgentCfg.description}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                  activeMeta.isProbing
                    ? "border-brand/30 bg-brand-soft text-brand"
                    : activeMeta.needsAuth
                      ? "border-danger/30 bg-danger/10 text-danger"
                      : activeMeta.ready && activeMeta.isLive
                        ? "border-ok/30 bg-ok/10 text-ok"
                        : "border-line bg-panel-2 text-dim",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    activeMeta.isProbing
                      ? "animate-pulse bg-brand"
                      : activeMeta.needsAuth
                        ? "bg-danger"
                        : activeMeta.ready && activeMeta.isLive
                          ? "bg-ok"
                          : "bg-dim/60",
                  )}
                />
                {activeMeta.isProbing
                  ? "Probing"
                  : activeMeta.needsAuth
                    ? "Auth needed"
                    : !activeMeta.isInstalled
                      ? "Missing"
                      : activeMeta.isLive
                        ? "Live"
                        : "Preset"}
              </span>

              {onRecheck && (
                <button
                  type="button"
                  onClick={onRecheck}
                  title="Recheck runtimes"
                  aria-label="Recheck runtimes"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                >
                  <RefreshCw className={cn("h-3 w-3", activeMeta.isProbing && "animate-spin")} />
                </button>
              )}
            </div>
          </div>

          {showUnavailableCard ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-panel-2">
                <Terminal className="h-4.5 w-4.5 text-dim" />
              </div>
              <h3 className="mt-3 text-[13.5px] font-medium text-ink">
                {activeMeta.needsAuth
                  ? `Sign in to ${activeAgentCfg.shortLabel}`
                  : `${activeAgentCfg.shortLabel} isn't installed`}
              </h3>
              <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-dim">
                {activeMeta.needsAuth
                  ? "Run the command below once in your terminal, then click Recheck."
                  : "Install the CLI below or switch to one of the ready runtimes on the left."}
              </p>

              <div className="mt-4 flex w-full max-w-sm items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2">
                <code className="truncate font-mono text-[11.5px] text-ink">
                  {activeMeta.needsAuth ? activeAgentCfg.loginHint : activeAgentCfg.installHint}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      activeMeta.needsAuth ? activeAgentCfg.loginHint : activeAgentCfg.installHint,
                    )
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                >
                  {copied ? (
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
            </div>
          ) : (
            <CommandPrimitive
              key={browsedId}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              {/* Search input */}
              <div className="shrink-0 border-b border-line px-3 py-2">
                <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-2.5 transition-colors focus-within:border-line-strong">
                  <Search className="h-3.5 w-3.5 shrink-0 text-dim" />
                  <CommandPrimitive.Input
                    autoFocus
                    value={search}
                    onValueChange={setSearch}
                    placeholder={`Search ${activeAgentCfg.shortLabel} models…`}
                    className="h-8 w-full bg-transparent text-[12.5px] text-ink outline-none focus-visible:outline-none placeholder:text-dim"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="text-[11px] text-dim hover:text-ink"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Model list */}
              <CommandPrimitive.List className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
                <CommandPrimitive.Empty className="py-10 text-center text-[12.5px] text-dim">
                  No models match &ldquo;{search}&rdquo; in {activeAgentCfg.shortLabel}.
                </CommandPrimitive.Empty>

                <CommandPrimitive.Group className="space-y-0.5">
                  {activeMeta.models.map((opt) => {
                    const isSelected = agentId === browsedId && currentModelValue === opt.value;
                    const { provider, displayName } = splitProviderPrefix(opt);
                    const ctxBadge = formatContextBadge(browsedId, opt.value);
                    const showSubtitle =
                      opt.value !== displayName &&
                      !displayName.toLowerCase().includes(opt.value.toLowerCase());

                    return (
                      <CommandPrimitive.Item
                        key={`${browsedId}:${opt.value}`}
                        value={`${displayName} ${opt.value} ${provider ?? ""} ${opt.description ?? ""}`}
                        onSelect={() => {
                          if (browsedId !== agentId) {
                            onSelectAgent(browsedId);
                          }
                          onSelectModel(browsedId, opt.value);
                          onOpenChange(false);
                        }}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors outline-none select-none data-[selected=true]:bg-panel-2",
                          isSelected && "bg-brand-soft/70 data-[selected=true]:bg-brand-soft",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "truncate text-[13px]",
                                isSelected ? "font-semibold text-ink" : "font-medium text-ink",
                              )}
                            >
                              {displayName}
                            </span>
                            {provider && (
                              <span className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-dim">
                                {provider}
                              </span>
                            )}
                          </div>
                          {(showSubtitle || opt.description) && (
                            <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-dim">
                              {showSubtitle && (
                                <span className="truncate font-mono text-[10.5px] opacity-80">
                                  {opt.value}
                                </span>
                              )}
                              {showSubtitle && opt.description && (
                                <span aria-hidden className="opacity-40">
                                  ·
                                </span>
                              )}
                              {opt.description && (
                                <span className="truncate">{opt.description}</span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-dim">
                            {ctxBadge}
                          </span>
                          <span
                            className={cn(
                              "flex h-4 w-4 items-center justify-center rounded-full",
                              isSelected ? "bg-brand text-[var(--brand-contrast)]" : "text-transparent",
                            )}
                          >
                            <Check className="h-2.5 w-2.5 stroke-[2.75]" />
                          </span>
                        </div>
                      </CommandPrimitive.Item>
                    );
                  })}
                </CommandPrimitive.Group>
              </CommandPrimitive.List>

              {/* Footer — Reasoning effort pills + hints */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel-2/35 px-3 py-2">
                {activeMeta.efforts.length > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-3 w-3 shrink-0 text-dim" />
                    <span className="text-[10.5px] text-dim">Effort</span>
                    <div className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5">
                      {activeMeta.efforts.map((eff) => {
                        const active = currentEffortValue === eff.value;
                        return (
                          <button
                            key={eff.value}
                            type="button"
                            onClick={() => {
                              if (browsedId !== agentId) onSelectAgent(browsedId);
                              onSelectEffort(browsedId, eff.value);
                            }}
                            className={cn(
                              "rounded px-2 py-0.5 text-[10.5px] transition-colors",
                              active
                                ? "bg-panel-2 font-medium text-ink shadow-xs"
                                : "text-dim hover:text-ink",
                            )}
                          >
                            {effortLabelShort(eff.value, eff.name)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-dim">{activeAgentCfg.label}</span>
                )}

                <div className="hidden items-center gap-2 font-mono text-[10px] text-dim sm:flex">
                  <span>↑↓ move</span>
                  <span>↵ pick</span>
                  <span>esc</span>
                </div>
              </div>
            </CommandPrimitive>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
