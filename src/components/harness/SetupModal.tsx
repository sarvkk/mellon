"use client";

import * as React from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ACP_AGENT_IDS,
  ACP_AGENTS,
  type AcpAgentId,
  type AcpBinaryStatus,
  type AcpConfigOptionValue,
} from "@/lib/acp/protocol";

interface SetupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: AcpAgentId;
  onAgentChange: (id: AcpAgentId) => void;
  agentStatuses: AcpBinaryStatus[];
  models: AcpConfigOptionValue[];
  model: string;
  onModelChange: (model: string) => void;
  effort: string;
  efforts: AcpConfigOptionValue[];
  onEffortChange: (effort: string) => void;
  rechecking: boolean;
  onRecheck: () => void;
  onCopyCommand: (command: string) => void;
  onComplete: (answers: Record<string, string>) => void;
}

const DEPTH_OPTIONS = [
  { id: "intuition", label: "Intuition first", hint: "Mental models and analogies" },
  { id: "builder", label: "Build with me", hint: "Code, diffs, and edge cases" },
  { id: "research", label: "Go deep", hint: "Specs, tradeoffs, and systems" },
] as const;

const RECALL_OPTIONS = [
  { id: "teachback", label: "Teach-back", hint: "Explain it in your own words" },
  { id: "quiz", label: "Quick quiz", hint: "Retrieval checks after each step" },
  { id: "build", label: "Mini build", hint: "A small task for active recall" },
] as const;

export function SetupModal({
  open,
  onOpenChange,
  agentId,
  onAgentChange,
  agentStatuses,
  models,
  model,
  onModelChange,
  effort,
  efforts,
  onEffortChange,
  rechecking,
  onRecheck,
  onCopyCommand,
  onComplete,
}: SetupModalProps) {
  const [step, setStep] = React.useState(0);
  const [answers, setAnswers] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const activeStatus = agentStatuses.find((status) => status.id === agentId);
  const installed = Boolean(activeStatus?.installed);
  const agent = ACP_AGENTS[agentId];
  const installHint = activeStatus?.installHint ?? agent.installHint;

  const chooseAnswer = (key: string, label: string) => {
    setAnswers((current) => ({ ...current, [key]: label }));
  };

  const finish = () => {
    onComplete(answers);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="max-w-[620px] gap-0 rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[620px]"
      >
        <DialogHeader className="border-b border-line px-5 py-4">
          <div className="flex items-center justify-between pr-7">
            <DialogTitle className="text-[15px]">Set up this track</DialogTitle>
            <span className="font-mono text-[10.5px] text-dim">{step + 1} / 3</span>
          </div>
          <DialogDescription className="text-[12.5px] text-dim">
            Choose an agent, set its model, then decide how Mellon should teach.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-[330px] px-5 py-5">
          {step === 0 && (
            <section className="space-y-4">
              <div>
                <h3 className="text-[13px] font-medium text-ink">Learning runtime</h3>
                <p className="mt-1 text-[12px] text-dim">
                  Runtime availability is detected from your local machine.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ACP_AGENT_IDS.map((id) => {
                  const status = agentStatuses.find((item) => item.id === id);
                  const isActive = id === agentId;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onAgentChange(id)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg border px-3 py-3 text-left transition-colors",
                        isActive
                          ? "border-brand bg-brand-soft"
                          : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          status?.installed ? "bg-ok" : "bg-dim/40",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-ink">
                          {ACP_AGENTS[id].shortLabel}
                        </span>
                        <span className="mt-0.5 block truncate font-mono text-[10.5px] text-dim">
                          {status?.installed ? status.version || "Installed" : "Not installed"}
                        </span>
                      </span>
                      {isActive && <Check className="h-4 w-4 text-brand" />}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-line bg-canvas px-3 py-2.5">
                  {installed ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[12px] text-dim">Ready to use</span>
                      <button
                        type="button"
                        onClick={onRecheck}
                        disabled={rechecking}
                        className="inline-flex items-center gap-1.5 text-[11.5px] text-dim hover:text-ink"
                      >
                        <RefreshCw className={cn("h-3 w-3", rechecking && "animate-spin")} />
                        Recheck
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[12px] text-dim">
                        Install {agent.shortLabel}, or choose another runtime above.
                      </p>
                      <div className="flex items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 py-2">
                        <code className="truncate text-[11px] text-ink">{installHint}</code>
                        <button
                          type="button"
                          onClick={() => onCopyCommand(installHint)}
                          className="shrink-0 text-dim hover:text-ink"
                          aria-label="Copy install command"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            </section>
          )}

          {step === 1 && (
            <section className="space-y-4">
              <div>
                <h3 className="text-[13px] font-medium text-ink">Model and reasoning</h3>
                <p className="mt-1 text-[12px] text-dim">
                  Available values are reported by {agent.shortLabel}.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="text-[11.5px] text-dim">Model</span>
                  <select
                    value={model}
                    onChange={(event) => onModelChange(event.target.value)}
                    className="h-9 w-full rounded-md border border-line bg-canvas px-2.5 text-[12.5px] text-ink outline-none focus:ring-2 focus:ring-brand"
                  >
                    {models.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.name || option.value}
                      </option>
                    ))}
                    {models.length === 0 && <option value="">Use runtime default</option>}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-[11.5px] text-dim">Reasoning effort</span>
                  <select
                    value={effort}
                    onChange={(event) => onEffortChange(event.target.value)}
                    className="h-9 w-full rounded-md border border-line bg-canvas px-2.5 text-[12.5px] text-ink outline-none focus:ring-2 focus:ring-brand"
                  >
                    {efforts.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.name || option.value}
                      </option>
                    ))}
                    {efforts.length === 0 && <option value="">Runtime default</option>}
                  </select>
                </label>
              </div>

              <div className="rounded-lg border border-line bg-canvas px-3 py-3">
                <p className="text-[12.5px] leading-relaxed text-dim">
                  Mellon can use the selected runtime as a tutor, a builder, or a reviewer. These
                  settings apply to new turns in this track.
                </p>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-5">
              <ChoiceGrid
                title="How should it teach?"
                options={DEPTH_OPTIONS}
                selected={answers.depth}
                onSelect={(label) => chooseAnswer("depth", label)}
              />
              <ChoiceGrid
                title="How should it check understanding?"
                options={RECALL_OPTIONS}
                selected={answers.recall}
                onSelect={(label) => chooseAnswer("recall", label)}
              />
            </section>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 !mt-0 flex-row items-center justify-between border-t border-line bg-panel-2/40 px-5 py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => (step === 0 ? onOpenChange(false) : setStep((value) => value - 1))}
            className="text-[12px] text-dim"
          >
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          <div className="flex items-center gap-2">
            {step === 2 && (
              <Button variant="ghost" size="sm" onClick={finish} className="text-[12px] text-dim">
                Skip
              </Button>
            )}
            <Button
              variant="accent"
              size="sm"
              onClick={() => (step === 2 ? finish() : setStep((value) => value + 1))}
              className="h-8 rounded-md text-[12px]"
            >
              {step === 2 ? "Start learning" : "Continue"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChoiceGrid({
  title,
  options,
  selected,
  onSelect,
}: {
  title: string;
  options: readonly { id: string; label: string; hint: string }[];
  selected?: string;
  onSelect: (label: string) => void;
}) {
  return (
    <div>
      <h3 className="mb-2 text-[12.5px] font-medium text-ink">{title}</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => {
          const active = selected === option.label;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onSelect(option.label)}
              className={cn(
                "rounded-lg border px-3 py-2.5 text-left transition-colors",
                active
                  ? "border-brand bg-brand-soft"
                  : "border-line bg-canvas hover:border-line-strong hover:bg-panel-2",
              )}
            >
              <span className="block text-[12.5px] font-medium text-ink">{option.label}</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-dim">{option.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
