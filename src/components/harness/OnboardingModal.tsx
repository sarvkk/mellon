"use client";

import * as React from "react";
import { BookOpen, Check, ChevronLeft, Monitor, Moon, Sun } from "lucide-react";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ACP_AGENTS, type AcpAgentId, type AcpBinaryStatus, type LearningMode } from "@/lib/acp/protocol";
import { STUDY_ACTIONS } from "@/lib/study-actions";
import { THEME_PRESETS } from "@/lib/theme-presets";
import { AnalyticsConsent } from "./AnalyticsConsent";
import { ThemePreviewSwatch } from "./settings/ThemePreviewSwatch";
import { useThemeManagement } from "./settings/useThemeManagement";

const steps = [
  ["How do you want to study?", "Choose a starting mode. Type / in the prompt to switch anytime."],
  ["Pick your default agent", "Choose which agent to start with on this device."],
  ["Choose your workspace theme", "Preview changes here. Fine-tune colors in Settings → Appearance."],
  ["Ready to study?", "Take a quick tour of the workspace or jump straight in."],
];

const choice = "flex min-w-0 items-center gap-3 rounded-xl border border-line p-3 text-left hover:bg-panel-2 aria-pressed:border-brand aria-pressed:bg-brand-soft focus-visible:outline-brand";

function Selection({ active }: { active: boolean }) {
  return <span aria-hidden className={active
    ? "ml-auto grid size-4 shrink-0 place-items-center rounded-full bg-brand text-brand-contrast"
    : "ml-auto size-4 shrink-0 rounded-full border border-line"}>
    {active && <Check className="size-3" />}
  </span>;
}

function ThemeChoices() {
  const { themeMode, setThemeMode, themePreset, setThemePreset, resolvedDark } = useThemeManagement();
  return (
    <>
      <div className="mb-5 inline-flex rounded-lg border border-line p-1">
        {([["system", Monitor], ["light", Sun], ["dark", Moon]] as const).map(([mode, Icon]) => (
          <button key={mode} aria-pressed={themeMode === mode} onClick={() => setThemeMode(mode)}
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-dim capitalize aria-pressed:bg-panel-2 aria-pressed:text-ink">
            <Icon className="size-3.5" />{mode}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {THEME_PRESETS.map(preset => (
          <button key={preset.id} aria-pressed={themePreset === preset.id} onClick={() => setThemePreset(preset.id)}
            className={choice + " flex-col !items-stretch !gap-2 !p-2"}>
            <ThemePreviewSwatch palette={resolvedDark ? preset.dark : preset.light} />
            <span className="flex items-center text-xs">{preset.label}<Selection active={themePreset === preset.id} /></span>
          </button>
        ))}
      </div>
    </>
  );
}

export function OnboardingModal({ defaultMode, agentId, statuses, statusKnown, onFinish }: {
  defaultMode: LearningMode;
  agentId: AcpAgentId;
  statuses: AcpBinaryStatus[];
  statusKnown: boolean;
  onFinish: (tour: boolean, mode?: LearningMode, agent?: AcpAgentId) => void;
}) {
  const [step, setStep] = React.useState(0);
  const [mode, setMode] = React.useState(defaultMode);
  const [agent, setAgent] = React.useState<AcpAgentId>();
  const installed = statuses.filter(s => s.installed && (s.id !== "api" || s.version === "env key"));
  const last = step === steps.length - 1;
  const advance = () => last ? onFinish(true, mode, agent) : setStep(step + 1);
  const focusHeading = React.useCallback((node: HTMLHeadingElement | null) => node?.focus(), []);

  return (
    <Dialog open onOpenChange={open => { if (!open) onFinish(false); }}>
      <DialogContent showCloseButton={false}
        className="flex h-[min(660px,92dvh)] flex-col gap-0 bg-panel p-0 text-ink sm:max-w-[min(860px,94vw)]"
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.repeat) {
            event.preventDefault();
            advance();
          }
        }}>
        <div className="flex items-center gap-2 px-5 pt-5 font-semibold sm:px-8 sm:pt-8">
          <BookOpen className="size-5" /> Mellon
        </div>
        <div key={step} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-9">
          <div className="mb-5 flex items-center gap-1.5 text-xs text-dim">
            {steps.map(([title], i) => <span key={title} className={i === step ? "h-1 w-9 rounded bg-ink" : "h-1 w-5 rounded bg-ink/20"} />)}
            <span className="ml-2">{step + 1} of {steps.length}</span>
          </div>
          <DialogTitle ref={focusHeading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl">{steps[step][0]}</DialogTitle>
          <DialogDescription className="mt-2 mb-6 text-sm text-dim">{steps[step][1]}</DialogDescription>
          {step === 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {STUDY_ACTIONS.map(action => (
                <button key={action.mode} className={choice} aria-pressed={mode === action.mode} onClick={() => setMode(action.mode)}>
                  <span>
                    <span className="block font-medium first-letter:uppercase">{action.verb} {action.object}</span>
                    <span className="mt-1 block text-xs text-dim">{action.hint}</span>
                  </span>
                  <Selection active={mode === action.mode} />
                </button>
              ))}
            </div>
          )}
          {step === 1 && <>
            <p className="mb-3 text-xs text-dim">{!statusKnown ? "Checking for agents. You can continue while we check." :
              installed.length ? "Detected on this device" : "No agents detected. You can continue without one."}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {installed.map(({ id }) => (
                <button key={id} className={choice} aria-pressed={(agent ?? agentId) === id} onClick={() => setAgent(id)}>
                  <AgentAvatar agentId={id} size="sm" state="idle" />
                  {ACP_AGENTS[id].shortLabel}
                  <Selection active={(agent ?? agentId) === id} />
                </button>
              ))}
            </div>
            <p className="mt-5 text-xs text-dim">Manage connections in Settings → Models &amp; Agents.</p>
          </>}
          {step === 2 && <ThemeChoices />}
          {last && <AnalyticsConsent />}
        </div>
        <div className="mx-4 flex items-center gap-2 border-t border-line py-4 sm:mx-8 sm:py-6">
          <Button variant="ghost" size="sm" className="mr-auto text-dim" onClick={() => last ? onFinish(false, mode, agent) : onFinish(false)}>
            {last ? "Skip tour" : "Set up later"}
          </Button>
          {step > 0 && <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}><ChevronLeft />Back</Button>}
          <Button variant="accent" size="sm" onClick={advance}>{last ? "Take tour" : "Continue"}<kbd className="ml-2 hidden rounded border border-current/30 px-1 text-xs sm:inline">Ctrl ↵</kbd></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
