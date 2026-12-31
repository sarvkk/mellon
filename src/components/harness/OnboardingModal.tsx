"use client";

import * as React from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, FlaskConical, Monitor, Moon, SlidersHorizontal, Sun } from "lucide-react";
import { AgentAvatar } from "@/components/beautiful-ui/AgentAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ACP_AGENTS, type AcpAgentId, type AcpBinaryStatus, type LearningMode } from "@/lib/acp/protocol";
import { STUDY_ACTIONS } from "@/lib/study-actions";
import { THEME_PRESETS } from "@/lib/theme-presets";
import { AnalyticsConsent } from "./AnalyticsConsent";
import { ThemePreviewSwatch } from "./settings/ThemePreviewSwatch";
import { useThemeManagement } from "./settings/useThemeManagement";
import { useDesktopPlatform } from "./workspace/DesktopWindowControls";

const steps = [
  ["How do you want to study?", "Choose a starting mode. Type / in the prompt to switch anytime."],
  ["Pick your default agent", "An agent connects Mellon to the AI that answers your questions. You can switch models in the prompt box."],
  ["Choose your workspace theme", "Preview changes here. Fine-tune colors in Settings → Appearance."],
  ["Ready to study?", "Take a quick tour of the workspace or jump straight in."],
];

const choice = "flex min-w-0 items-center gap-3 rounded-xl border border-line p-3 text-left hover:bg-panel-2 aria-pressed:border-brand aria-pressed:bg-brand-soft focus-visible:outline-brand";

function MellonMark() {
  return (
    <>
      <img src="/brand/mark-light.svg" alt="" className="size-8 dark:hidden" />
      <img src="/brand/mark-dark.svg" alt="" className="hidden size-8 dark:block" />
    </>
  );
}

type FinishOnboarding = (destination: "tour" | "exercise" | null, mode?: LearningMode, agent?: AcpAgentId) => void;

function Welcome({ onSetup, onFinish }: { onSetup: () => void; onFinish: FinishOnboarding }) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  return (
    <DialogContent showCloseButton={false} initialFocus={heading} finalFocus={false}
      className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden bg-panel p-0 text-ink sm:max-w-[540px]">
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-3 sm:px-8 sm:pt-8">
        <MellonMark />
        <DialogTitle ref={heading} tabIndex={-1} className="mt-3 text-2xl font-semibold tracking-tight outline-none sm:mt-4 sm:text-3xl">
          Welcome to Mellon
        </DialogTitle>
        <DialogDescription className="mt-2 text-sm leading-relaxed text-dim">
          Bring a question, a paper, or some code. Your AI tutor will ask you to predict what happens and explain why.
        </DialogDescription>
        <div className="my-3 space-y-3 rounded-xl border border-line bg-canvas p-3 text-sm sm:my-5 sm:space-y-4 sm:p-4">
          <div>
            <p className="mb-1 text-xs font-medium text-dim">You <code className="ml-1 text-brand">/explain</code></p>
            Why does binary search need a sorted list?
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-brand">Tutor</p>
            You’re looking for 8. The middle number is 5. Which half can you skip? What if I shuffled the list?
            <div className="mt-3 flex gap-1.5 font-mono text-xs">
              {[1, 3, 5, 8, 12].map(n => (
                <span key={n} className={`grid size-8 place-items-center rounded-md border ${n === 5 ? "border-brand bg-brand-soft font-semibold text-brand" : "border-line bg-panel"}`}>{n}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="-mx-2">
          <button type="button" onClick={() => onFinish("exercise")}
            className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-panel-2">
            <FlaskConical className="size-4 shrink-0 text-brand" />
            <span className="flex-1 font-medium">Try an offline exercise
              <span className="mt-0.5 block text-xs font-normal text-dim">No account or model needed.</span>
            </span>
            <ChevronRight className="size-4 text-dim" />
          </button>
          <button type="button" onClick={onSetup}
            className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-panel-2">
            <SlidersHorizontal className="size-4 shrink-0 text-brand" />
            <span className="flex-1 font-medium">Set up Mellon
              <span className="mt-0.5 block text-xs font-normal text-dim">Pick a study mode, agent, and theme.</span>
            </span>
            <ChevronRight className="size-4 text-dim" />
          </button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-line px-3 py-3 sm:px-8 sm:py-5">
        <Button variant="ghost" className="text-dim" onClick={() => onFinish(null)}>Skip for now</Button>
        <Button variant="accent" size="lg" onClick={() => onFinish("tour")}>Show me around <ArrowRight /></Button>
      </div>
    </DialogContent>
  );
}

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

export function OnboardingModal({ defaultMode, agentId, statuses, checking, statusError, settingsOpen, onOpenSettings, onFinish }: {
  defaultMode: LearningMode;
  agentId: AcpAgentId;
  statuses: AcpBinaryStatus[];
  checking: boolean;
  statusError: boolean;
  settingsOpen: boolean;
  onOpenSettings: (section: "agents" | "providers") => void;
  onFinish: FinishOnboarding;
}) {
  const [step, setStep] = React.useState<number | null>(null);
  const [mode, setMode] = React.useState(defaultMode);
  const [agent, setAgent] = React.useState<AcpAgentId>();
  const installed = statuses.filter(s => s.installed && (s.id !== "api" || s.version === "env key"));
  const last = step === steps.length - 1;
  const { isMacDesktop } = useDesktopPlatform();
  const mac = isMacDesktop || (typeof navigator !== "undefined" && /Mac/.test(navigator.platform));
  const focusHeading = React.useCallback((node: HTMLHeadingElement | null) => node?.focus(), []);

  // Keep the learner's selections while they connect a provider in Settings.
  if (settingsOpen) return null;
  if (step === null) {
    return (
      <Dialog open onOpenChange={open => { if (!open) onFinish(null); }}>
        <Welcome onSetup={() => setStep(0)} onFinish={onFinish} />
      </Dialog>
    );
  }

  const advance = () => last ? onFinish("tour", mode, agent) : setStep(step + 1);
  return (
    <Dialog open onOpenChange={open => { if (!open) onFinish(null); }}>
      <DialogContent showCloseButton={false} finalFocus={false}
        className="flex h-[min(620px,92dvh)] flex-col gap-0 bg-panel p-0 text-ink sm:max-w-[min(780px,94vw)]"
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.repeat) {
            event.preventDefault();
            advance();
          }
        }}>
        <div className="flex items-center gap-2 px-5 pt-5 font-semibold sm:px-8 sm:pt-8">
          <MellonMark /> Set up Mellon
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
                    <code className="block text-xs text-brand">/{action.mode}</code>
                    <span className="mt-1 block font-medium first-letter:uppercase">{action.verb} {action.object}</span>
                    <span className="mt-1 block text-xs text-dim">{action.hint}</span>
                  </span>
                  <Selection active={mode === action.mode} />
                </button>
              ))}
            </div>
          )}
          {step === 1 && <>
            <p role="status" className="mb-3 text-sm text-dim">{checking ? "Checking for agents. You can continue while we check." :
              statusError ? "Couldn’t check this device. Open Agents to retry." :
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
            <div className="mt-5 space-y-3 border-t border-line pt-5 text-sm text-dim">
              <div className="flex items-center gap-3">
                <Button variant="outline" className="w-24 text-ink" onClick={() => onOpenSettings("agents")}>Agents</Button>
                Install an agent or check sign-in instructions.
              </div>
              <div className="flex items-center gap-3">
                <Button variant="outline" className="w-24 text-ink" onClick={() => onOpenSettings("providers")}>Providers</Button>
                Connect a local model server or add an API key.
              </div>
            </div>
          </>}
          {step === 2 && <ThemeChoices />}
          {last && <AnalyticsConsent />}
        </div>
        <div className="mx-3 flex shrink-0 flex-wrap items-center gap-1 border-t border-line py-4 sm:mx-8 sm:gap-2 sm:py-6">
          <Button variant="ghost" size="sm" className="mr-auto text-dim" onClick={() => last ? onFinish(null, mode, agent) : onFinish(null)}>
            {last ? "Skip tour" : "Set up later"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setStep(step === 0 ? null : step - 1)}><ChevronLeft />Back</Button>
          <Button variant="accent" size="sm" onClick={advance}>{last ? "Take tour" : "Continue"}<kbd aria-hidden className="ml-2 hidden rounded border border-current/30 px-1 text-xs sm:inline">{mac ? "⌘" : "Ctrl"} ↵</kbd></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
