"use client";

import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import type {StudySessionSummary} from "@/components/beautiful-ui/SidebarNav";

interface RenameDialogProps {
  renamingId: string | null;
  renameValue: string;
  setRenameValue: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function RenameDialog({
  renamingId,
  renameValue,
  setRenameValue,
  onClose,
  onSubmit,
}: RenameDialogProps) {
  return (
    <Dialog
      open={Boolean(renamingId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton
        className="max-w-[420px] rounded-xl border border-line bg-panel p-5 text-ink sm:max-w-[420px]"
      >
        <DialogHeader>
          <DialogTitle>Rename track</DialogTitle>
          <DialogDescription>Give this study track a clear name.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5">
            <span className="text-[11.5px] text-dim">Track name</span>
            <input
              autoFocus
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              maxLength={80}
              className="h-9 w-full rounded-md border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand"
            />
          </label>
          <DialogFooter className="mt-0 flex-row justify-end border-t-0 p-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" size="sm" disabled={!renameValue.trim()}>
              Save name
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface SnoozeDialogProps {
  snoozingSession: StudySessionSummary | null;
  snoozeMode: "duration" | "datetime";
  setSnoozeMode: (mode: "duration" | "datetime") => void;
  snoozeAmount: string;
  setSnoozeAmount: (value: string) => void;
  snoozeUnit: "minutes" | "hours" | "days";
  setSnoozeUnit: (unit: "minutes" | "hours" | "days") => void;
  snoozeDateTime: string;
  setSnoozeDateTime: (value: string) => void;
  resolvedSnoozeDate: Date | null;
  onClose: () => void;
  onSubmit: () => void;
}

export function SnoozeDialog({
  snoozingSession,
  snoozeMode,
  setSnoozeMode,
  snoozeAmount,
  setSnoozeAmount,
  snoozeUnit,
  setSnoozeUnit,
  snoozeDateTime,
  setSnoozeDateTime,
  resolvedSnoozeDate,
  onClose,
  onSubmit,
}: SnoozeDialogProps) {
  return (
    <Dialog open={Boolean(snoozingSession)} onOpenChange={(open) => {
      if (!open) onClose();
    }}>
      <DialogContent
        showCloseButton
        className="max-w-[420px] rounded-xl border border-line bg-panel p-5 text-ink sm:max-w-[420px]"
      >
        <DialogHeader>
          <DialogTitle>Snooze track</DialogTitle>
          <DialogDescription className="truncate">
            {snoozingSession?.title ?? "Choose when this track should return."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          className="space-y-4"
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSnoozeMode("duration")}
              className={`flex-1 rounded-md px-3 py-2 text-[12px] font-medium transition-colors ${
                snoozeMode === "duration"
                  ? "bg-brand text-brand-contrast"
                  : "bg-panel-2 text-dim hover:text-ink"
              }`}
            >
              Duration
            </button>
            <button
              type="button"
              onClick={() => setSnoozeMode("datetime")}
              className={`flex-1 rounded-md px-3 py-2 text-[12px] font-medium transition-colors ${
                snoozeMode === "datetime"
                  ? "bg-brand text-brand-contrast"
                  : "bg-panel-2 text-dim hover:text-ink"
              }`}
            >
              Date/time
            </button>
          </div>

          {snoozeMode === "duration" ? (
            <div className="flex gap-2">
              <input
                autoFocus
                type="number"
                min="1"
                step="1"
                value={snoozeAmount}
                onChange={(event) => setSnoozeAmount(event.target.value)}
                className="h-9 w-20 rounded-md border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand"
              />
              <select
                value={snoozeUnit}
                onChange={(event) =>
                  setSnoozeUnit(event.target.value as "minutes" | "hours" | "days")
                }
                className="h-9 flex-1 rounded-md border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
              </select>
            </div>
          ) : (
            <input
              autoFocus
              type="datetime-local"
              value={snoozeDateTime}
              onChange={(event) => setSnoozeDateTime(event.target.value)}
              className="h-9 w-full rounded-md border border-line bg-canvas px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand"
            />
          )}

          {resolvedSnoozeDate && (
            <p className="text-[11.5px] text-dim">
              Track will return on{" "}
              {resolvedSnoozeDate.toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </p>
          )}

          <DialogFooter className="mt-0 flex-row justify-end border-t-0 p-0">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!resolvedSnoozeDate}
            >
              Snooze
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
