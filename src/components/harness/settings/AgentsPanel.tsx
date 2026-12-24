"use client";

import * as React from "react";
import { ACP_AGENTS, ACP_AGENT_IDS, type AcpAgentId } from "@/lib/acp/protocol";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { Check, Copy, RotateCcw, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SettingsPanelContext } from "./settings-types";

interface AgentRegistryEntry {
  id: AcpAgentId;
  label: string;
  shortLabel: string;
  description: string;
  command: string;
  args: string[];
  envKeys: string[];
  envVar: string;
  baseCommand: string;
  baseArgs: string[];
  isCli: boolean;
  overridden: boolean;
}

function splitArgsInput(raw: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null = null;
  while ((match = re.exec(raw)) !== null) {
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    if (value) out.push(value);
  }
  return out;
}

export default function AgentsPanel({ ctx }: { ctx: SettingsPanelContext }) {
  const {
    StyledSelect,
    agentStatuses,
    copiedCmd,
    handleCopy,
    handleEffortChange,
    handleModelChange,
    handleRecheck,
    liveEffortsFor,
    liveModelsFor,
    probeErrors,
    selectedEfforts,
    selectedModels,
  } = ctx;

  const [registry, setRegistry] = React.useState<Partial<Record<AcpAgentId, AgentRegistryEntry>>>({});
  const [editingId, setEditingId] = React.useState<AcpAgentId | null>(null);
  const [draftCommand, setDraftCommand] = React.useState("");
  const [draftArgs, setDraftArgs] = React.useState("");
  const [savingId, setSavingId] = React.useState<AcpAgentId | null>(null);

  const applyRegistryPayload = React.useCallback((payload: { agents?: AgentRegistryEntry[] } | null) => {
    if (!payload?.agents) return;
    const next: Partial<Record<AcpAgentId, AgentRegistryEntry>> = {};
    for (const entry of payload.agents) next[entry.id] = entry;
    setRegistry(next);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/acp/agents")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) applyRegistryPayload(data);
      })
      .catch(() => {
        // registry UI falls back to built-in defaults
      });
    return () => {
      cancelled = true;
    };
  }, [applyRegistryPayload]);

  const startEditing = (id: AcpAgentId, entry: AgentRegistryEntry | undefined) => {
    const fallback = ACP_AGENTS[id];
    setEditingId(id);
    setDraftCommand(entry?.command ?? fallback.command);
    setDraftArgs((entry?.args ?? fallback.args).join(" "));
  };

  const saveOverride = async (id: AcpAgentId) => {
    const command = draftCommand.trim();
    if (!command) {
      toast.error("Command is required for an override.");
      return;
    }
    setSavingId(id);
    try {
      const res = await fetch("/api/acp/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: id,
          command,
          args: splitArgsInput(draftArgs),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ error?: string } & { agents?: AgentRegistryEntry[] })
        | null;
      if (!res.ok) throw new Error(data?.error || "Failed to save override.");
      applyRegistryPayload(data);
      setEditingId(null);
      handleRecheck();
      toast.success(`${ACP_AGENTS[id].shortLabel} override saved`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save override.");
    } finally {
      setSavingId(null);
    }
  };

  const resetOverride = async (id: AcpAgentId) => {
    setSavingId(id);
    try {
      const res = await fetch("/api/acp/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: id, reset: true }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ error?: string } & { agents?: AgentRegistryEntry[] })
        | null;
      if (!res.ok) throw new Error(data?.error || "Failed to reset override.");
      applyRegistryPayload(data);
      setEditingId((current) => (current === id ? null : current));
      handleRecheck();
      toast.success(`${ACP_AGENTS[id].shortLabel} reset to defaults`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reset override.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <>
      <div className="space-y-3">
        {ACP_AGENT_IDS.map((id) => {
          const base = ACP_AGENTS[id];
          const entry = registry[id];
          const agent = entry ? { ...base, ...entry } : base;
          const status = agentStatuses.find((a) => a.id === id);
          const installed = Boolean(status?.installed);
          const version = status?.version;
          const path = status?.path;
          const error = probeErrors[id];
          const needsAuth = Boolean(error) && /auth|login|sign/i.test(error ?? "");
          const models = liveModelsFor(id);
          const efforts = liveEffortsFor(id);
          const commandToCopy = needsAuth ? base.loginHint : base.installHint;
          const isCopied = copiedCmd === commandToCopy;
          const isEditing = editingId === id;
          const isSaving = savingId === id;
          const canOverride = Boolean(entry?.isCli);

          return (
            <div
              key={id}
              className="rounded-lg border border-line bg-canvas/55 p-3.5 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <AgentAvatar
                    agentId={id}
                    size="sm"
                    state={installed && !needsAuth ? "idle" : "waiting"}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-ink">{agent.shortLabel}</span>
                      {version && (
                        <span className="font-mono text-[10.5px] text-dim">{version}</span>
                      )}
                      {entry?.overridden && (
                        <span className="rounded border border-brand/40 bg-brand-soft px-1.5 py-0 text-[9.5px] font-medium text-brand">
                          Override
                        </span>
                      )}
                    </div>
                    <p
                      className="truncate font-mono text-[10.5px] text-dim"
                      title={
                        path ?? [agent.command, ...agent.args].filter(Boolean).join(" ")
                      }
                    >
                      {installed
                        ? (path ?? [agent.command, ...agent.args].filter(Boolean).join(" "))
                        : agent.description}
                    </p>
                  </div>
                </div>

                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-medium",
                    installed && !needsAuth
                      ? "border-ok/25 bg-ok/10 text-ok"
                      : needsAuth
                        ? "border-danger/25 bg-danger/10 text-danger"
                        : "border-line bg-panel-2 text-dim",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      installed && !needsAuth
                        ? "bg-ok"
                        : needsAuth
                          ? "bg-danger"
                          : "bg-dim/60",
                    )}
                  />
                  {installed && !needsAuth
                    ? "Ready"
                    : needsAuth
                      ? "Sign in needed"
                      : "Not installed"}
                </span>
              </div>

              {/* Installed & ready: inline Model + Effort controls */}
              {installed && !needsAuth && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-line/70 pt-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <span className="block text-[11px] text-dim">Model</span>
                    {models.length > 0 ? (
                      <StyledSelect
                        ariaLabel={`${agent.shortLabel} model`}
                        value={selectedModels[id] || models[0]?.value || ""}
                        options={models.map((m) => ({
                          value: m.value,
                          label: m.name || m.value,
                          description: m.description,
                        }))}
                        onValueChange={(next) => handleModelChange(id, next)}
                      />
                    ) : (
                      <div className="flex h-8 items-center rounded-md border border-dashed border-line bg-panel/50 px-2.5 text-[11.5px] text-dim">
                        Loads on first turn
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[11px] text-dim">Reasoning effort</span>
                    {efforts.length > 0 ? (
                      <StyledSelect
                        ariaLabel={`${agent.shortLabel} reasoning effort`}
                        value={selectedEfforts[id] || efforts[0]?.value || ""}
                        options={efforts.map((m) => ({
                          value: m.value,
                          label: m.name || m.value,
                        }))}
                        onValueChange={(next) => handleEffortChange(id, next)}
                      />
                    ) : (
                      <div className="flex h-8 items-center rounded-md border border-dashed border-line bg-panel/50 px-2.5 text-[11.5px] text-dim">
                        Default
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Missing or needs auth: actionable command strip */}
              {(!installed || needsAuth) && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-1.5">
                  <code className="truncate font-mono text-[11px] text-ink">
                    {commandToCopy}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(commandToCopy)}
                    className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                    aria-label={needsAuth ? "Copy login command" : "Copy install command"}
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
              )}

              {/* Per-agent command/args override editor (user ~/.mellon/acp.config.json) */}
              {canOverride && (
                <>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line/70 pt-2">
                    <span
                      className="truncate font-mono text-[10.5px] text-dim"
                      title={[entry?.command ?? base.command, ...(entry?.args ?? base.args)].join(" ")}
                    >
                      {[entry?.command ?? base.command, ...(entry?.args ?? base.args)]
                        .filter(Boolean)
                        .join(" ")}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {entry?.overridden && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void resetOverride(id)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(id, entry))}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                        aria-expanded={isEditing}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        {isEditing ? "Close" : "Override"}
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2 grid gap-2 rounded-md border border-line bg-panel p-2.5">
                      <label className="grid gap-1 text-[10.5px] text-dim">
                        Command
                        <input
                          type="text"
                          value={draftCommand}
                          onChange={(e) => setDraftCommand(e.target.value)}
                          spellCheck={false}
                          className="h-8 rounded-md border border-line bg-canvas px-2.5 font-mono text-[11.5px] text-ink outline-none focus:border-brand"
                          aria-label={`${base.shortLabel} override command`}
                        />
                      </label>
                      <label className="grid gap-1 text-[10.5px] text-dim">
                        Arguments (space-separated, quote values with spaces)
                        <input
                          type="text"
                          value={draftArgs}
                          onChange={(e) => setDraftArgs(e.target.value)}
                          spellCheck={false}
                          placeholder="acp"
                          className="h-8 rounded-md border border-line bg-canvas px-2.5 font-mono text-[11.5px] text-ink outline-none focus:border-brand"
                          aria-label={`${base.shortLabel} override arguments`}
                        />
                      </label>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[10px] text-dim">
                          Saved to ~/.mellon/acp.config.json
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded border border-line px-2 py-1 text-[11px] text-dim transition-colors hover:text-ink"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void saveOverride(id)}
                            className="rounded border border-brand/50 bg-brand-soft px-2 py-1 text-[11px] font-medium text-brand transition-colors hover:brightness-110 disabled:opacity-50"
                          >
                            {isSaving ? "Saving…" : "Save override"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        <p className="pt-1 text-[11.5px] text-dim">
          Changes apply to new turns. You can also switch the active model directly from the prompt
          bar.
        </p>
      </div>
    </>
  );
}
