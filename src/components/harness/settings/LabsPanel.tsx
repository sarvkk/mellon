"use client";

import * as React from "react";
import { BookLock, EyeOff, FlaskConical, Leaf } from "lucide-react";
import { SettingsSwitch } from "./SettingsSwitch";
import { toast } from "sonner";
import {
  DEFAULT_LABS_SETTINGS,
  readLabsSettings,
  subscribeLabsSettings,
  writeLabsSettings,
  type LabsSettings,
} from "@/lib/labs";

export default function LabsPanel() {
  const [labs, setLabs] = React.useState<LabsSettings>(DEFAULT_LABS_SETTINGS);

  React.useEffect(() => {
    setLabs(readLabsSettings());
    return subscribeLabsSettings(setLabs);
  }, []);

  const handleToggleEconomy = (enabled: boolean) => {
    const next = writeLabsSettings({ economyMode: enabled });
    setLabs(next);
    toast(
      enabled
        ? "Economy mode enabled — using low effort and standard speed"
        : "Economy mode turned off — restored your model effort and speed settings",
    );
  };

  const handleToggleBlindRecall = (enabled: boolean) => {
    const next = writeLabsSettings({ blindRecall: enabled });
    setLabs(next);
    toast(
      enabled
        ? "Blind recall enabled — concept labels and hints stay hidden until you attempt"
        : "Blind recall turned off",
    );
  };

  const handleToggleClosedBookReader = (enabled: boolean) => {
    const next = writeLabsSettings({ closedBookReader: enabled });
    setLabs(next);
    toast(
      enabled
        ? "Closed-book Reader enabled — active sections hide during checkpoints"
        : "Closed-book Reader turned off",
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-lg border border-line bg-canvas/55 px-4 py-3 text-[12px] text-dim">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <p className="leading-relaxed">
          Opt-in experimental features. Everything here is off by default and can be toggled off at
          any time without changing your saved agent defaults.
        </p>
      </div>

      <section className="space-y-3">
        <h3 className="text-[12.5px] font-medium text-ink">Quota &amp; efficiency</h3>

        <div className="rounded-lg border border-line bg-canvas/55 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <Leaf className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span className="text-[13px] font-medium text-ink">Economy mode</span>
                <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-dim">
                  Beta
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-dim">
                Stretch remaining quota when you want lighter turns. While enabled, Mellon sends
                turns with lower reasoning effort, avoids priority/fast speed tiers, and asks the
                tutor to keep answers concise with fewer tool calls.
              </p>
            </div>
            <SettingsSwitch
              checked={labs.economyMode}
              onCheckedChange={handleToggleEconomy}
              ariaLabel="Toggle Economy mode"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3 text-[11px] text-dim">
            <span className="rounded-md border border-line bg-panel px-2 py-0.5">
              Effort: Low / Minimal
            </span>
            <span className="rounded-md border border-line bg-panel px-2 py-0.5">
              Speed: Standard (no Fast tier)
            </span>
            <span className="rounded-md border border-line bg-panel px-2 py-0.5">
              Prompt: Concise &amp; tool-frugal
            </span>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-[12.5px] font-medium text-ink">Productive friction</h3>

        <div className="rounded-lg border border-line bg-canvas/55 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <EyeOff className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span className="text-[13px] font-medium text-ink">Blind recall</span>
                <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-dim">
                  Beta
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-dim">
                Hide the concept title and hint button in Micro-Drill until you commit an answer, so
                the label cannot give away the technique. Includes a one-click{" "}
                <span className="text-ink">Reveal context</span> escape hatch.
              </p>
            </div>
            <SettingsSwitch
              checked={labs.blindRecall}
              onCheckedChange={handleToggleBlindRecall}
              ariaLabel="Toggle Blind recall"
            />
          </div>
        </div>

        <div className="rounded-lg border border-line bg-canvas/55 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <BookLock className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                <span className="text-[13px] font-medium text-ink">Closed-book Reader</span>
                <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-dim">
                  Beta
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-dim">
                Temporarily conceal the active section in the split-pane Reader whenever you start a
                Quiz, Teach-back, or Crucible checkpoint. Reveals automatically after the checkpoint
                or on an explicit peek.
              </p>
            </div>
            <SettingsSwitch
              checked={labs.closedBookReader}
              onCheckedChange={handleToggleClosedBookReader}
              ariaLabel="Toggle Closed-book Reader"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
