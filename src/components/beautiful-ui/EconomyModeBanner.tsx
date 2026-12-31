"use client";

import * as React from "react";
import { Leaf, Zap } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_LABS_SETTINGS,
  isEconomyBypassedOnce,
  readLabsSettings,
  setEconomyBypassOnce,
  subscribeLabsSettings,
  writeLabsSettings,
} from "@/lib/labs";

export function EconomyModeBanner() {
  const [economyMode, setEconomyMode] = React.useState(DEFAULT_LABS_SETTINGS.economyMode);
  const [bypassOnce, setBypassOnce] = React.useState(false);

  React.useEffect(() => {
    setEconomyMode(readLabsSettings().economyMode);
    setBypassOnce(isEconomyBypassedOnce());
    return subscribeLabsSettings((next) => {
      setEconomyMode(next.economyMode);
      setBypassOnce(isEconomyBypassedOnce());
    });
  }, []);

  if (!economyMode) return null;

  return (
    <div
      role="status"
      className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-dim"
    >
      <span className="inline-flex items-center gap-1.5">
        {bypassOnce ? (
          <>
            <Zap className="h-3 w-3 shrink-0 text-brand" aria-hidden="true" />
            <span className="font-medium text-ink">Full effort once</span>
            <span>· Next turn uses your saved effort &amp; speed</span>
          </>
        ) : (
          <>
            <Leaf className="h-3 w-3 shrink-0 text-brand" aria-hidden="true" />
            <span className="font-medium text-ink">Economy mode</span>
            <span>· Low effort · Standard speed · Concise replies</span>
          </>
        )}
      </span>
      <span className="inline-flex items-center gap-3">
        <button
          type="button"
          onClick={() => setEconomyBypassOnce(!bypassOnce)}
          className="text-[11px] font-medium text-ink/85 underline-offset-2 transition-colors hover:text-ink hover:underline"
        >
          {bypassOnce ? "Keep economy" : "Full effort once"}
        </button>
        <button
          type="button"
          onClick={() => {
            writeLabsSettings({ economyMode: false });
            toast("Economy mode turned off");
          }}
          className="text-[11px] font-medium text-dim underline-offset-2 transition-colors hover:text-ink hover:underline"
        >
          Turn off
        </button>
      </span>
    </div>
  );
}
