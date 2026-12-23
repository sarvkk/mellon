"use client";

import * as React from "react";

import {RefreshCw, RotateCcw} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";

import {cn} from "@/lib/utils";
import {ACP_AGENT_IDS} from "@/lib/acp/protocol";
import {THEME_CHANGE_EVENT} from "./settings/useThemeManagement";
import type {SettingsSection} from "./settings/settings-types";
import {NAV_ITEMS} from "./settings/settings-constants";
import {useSettingsSheetController, type SettingsSheetProps} from "./settings/useSettingsSheetController";

export type {SettingsSection};
export {THEME_CHANGE_EVENT};

const ProfilePanel = React.lazy(() => import("./settings/ProfilePanel"));
const AppearancePanel = React.lazy(() => import("./settings/AppearancePanel"));
const AgentsPanel = React.lazy(() => import("./settings/AgentsPanel"));
const ProvidersPanel = React.lazy(() => import("./settings/ProvidersPanel"));
const ShortcutsPanel = React.lazy(() => import("./settings/ShortcutsPanel"));
const SystemPanel = React.lazy(() => import("./settings/SystemPanel"));
const UpdatesPanel = React.lazy(() => import("./settings/UpdatesPanel"));

export function SettingsSheet(props: SettingsSheetProps) {
  const {
    open,
    onOpenChange,
    learnerProfile,
    onLearnerProfileChange,
  } = props;
  const {section, setSection, themeState, rechecking, triggerRecheck, readyCount, activeNav, panelContext} =
    useSettingsSheetController(props);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(700px,86vh)] max-w-[880px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[880px] sm:flex-row"
      >
        {/* Left Navigation Rail */}
        <aside className="flex shrink-0 flex-col border-b border-line bg-sidebar sm:w-[208px] sm:border-r sm:border-b-0">
          <div className="px-4 pt-4 pb-3">
            <DialogTitle className="text-[14px] font-semibold tracking-tight text-ink">
              Settings
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11.5px] text-dim">
              Mellon workspace
            </DialogDescription>
          </div>

          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto px-2.5 pb-2.5 sm:flex-1 sm:flex-col sm:overflow-visible sm:px-2.5 sm:pb-3"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={cn(
                    "flex shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors",
                    active
                      ? "bg-panel-2 font-medium text-ink"
                      : "text-dim hover:bg-panel-2/60 hover:text-ink",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        active ? "text-brand" : "text-dim",
                      )}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "agents" && (
                    <span className="font-mono text-[10.5px] tabular-nums text-dim">
                      {readyCount}/{ACP_AGENT_IDS.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden border-t border-line px-4 py-3 sm:block">
            <div className="flex items-center justify-between text-[11px] text-dim">
              <span className="font-mono">ACP v1</span>
              <span className="capitalize">{themeState.themeMode}</span>
            </div>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-4 pr-12">
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold tracking-tight text-ink">
                {activeNav.label}
              </h2>
              <p className="mt-0.5 text-[12px] text-dim">{activeNav.description}</p>
            </div>

            {section === "agents" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={triggerRecheck}
                className="shrink-0 border-line bg-canvas text-[11.5px] text-ink hover:bg-panel-2"
              >
                <RefreshCw className={cn("h-3 w-3", rechecking && "animate-spin")} />
                Recheck
              </Button>
            )}

            {section === "appearance" && themeState.readingIsCustom && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={themeState.resetReadingDefaults}
                className="shrink-0 text-[11.5px] text-dim hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" />
                Reset reading
              </Button>
            )}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <React.Suspense
              fallback={
                <div className="py-10 text-center text-[12px] text-dim">Loading settings…</div>
              }
            >
              {section === "learner" && learnerProfile && onLearnerProfileChange && (
                <ProfilePanel ctx={panelContext} />
              )}
              {section === "appearance" && <AppearancePanel ctx={panelContext} />}
              {section === "agents" && <AgentsPanel ctx={panelContext} />}
              {section === "providers" && <ProvidersPanel ctx={panelContext} />}
              {section === "shortcuts" && <ShortcutsPanel ctx={panelContext} />}
              {section === "system" && <SystemPanel ctx={panelContext} />}
              {section === "updates" && <UpdatesPanel ctx={panelContext} />}
            </React.Suspense>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
