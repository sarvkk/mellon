import { Checkbox } from "@/components/ui/checkbox";
import * as React from "react";
import { reminderKey } from "@/lib/reminder";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Clock3 } from "lucide-react";

function parseTime(input: string) {
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm)?$/i.exec(input.trim());
  if (!match) return null;
  const [, hours, minutes = "00", period] = match;
  let hour = Number(hours);
  if (Number(minutes) > 59 || hour > 23) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (period.toLowerCase() === "pm" ? 12 : 0);
  }
  return String(hour).padStart(2, "0") + ":" + minutes;
}

function displayTime(time: string) {
  const [hours, minutes] = time.split(":");
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "AM" : "PM"}`;
}

export function Reminder({ enabled }: { enabled: boolean }) {
  const [time, setTime] = React.useState(
    () => {
      const saved = localStorage.getItem(reminderKey) ?? "";
      return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(saved) ? saved : "";
    },
  );
  const [draft, setDraft] = React.useState<string | null>(null);

  function commitTime() {
    if (draft === null) return;
    const value = parseTime(draft);
    setDraft(null);
    if (!value) {
      toast.error("Enter a time like 9:30 AM or 14:30.");
    } else if (value !== time) {
      void change(value);
    }
  }

  async function change(value: string) {
    try {
      if (
        value && !time &&
        !window.mellonDesktop &&
        (!("Notification" in window) ||
          (await Notification.requestPermission()) !== "granted")
      ) {
        toast.error(
          "Allow notifications in your browser to receive reminders.",
        );
        return;
      }
      if (value) localStorage.setItem(reminderKey, value);
      else localStorage.removeItem(reminderKey);
      setTime(value);
    } catch {
      toast.error("Could not save the reminder.");
    }
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={!!time}
            disabled={!enabled && !time}
            onCheckedChange={checked => void change(checked ? "09:00" : "")}
          />
          Remind me when concepts are due
        </label>
        <p className="mt-1 pl-6 text-xs leading-relaxed text-dim">
          One daily notification for the active project while Mellon is running.
        </p>
      </div>
      {time && (
        <label className="relative ml-6 flex shrink-0 items-center">
          <Clock3 aria-hidden className="pointer-events-none absolute left-2.5 z-10 size-3.5 text-dim" />
          <Input
            aria-label="Daily reminder time"
            className="h-8 w-30 rounded-lg border-line bg-panel pl-8 pr-2 text-sm tabular-nums focus-visible:border-brand focus-visible:ring-brand/20"
            value={draft ?? displayTime(time)}
            onFocus={event => event.currentTarget.select()}
            onChange={event => setDraft(event.target.value)}
            onBlur={commitTime}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.stopPropagation();
                setDraft(null);
              }
            }}
          />
        </label>
      )}
    </section>
  );
}
