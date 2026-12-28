import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import * as React from "react";
import { reminderKey } from "@/lib/reminder";
import { toast } from "sonner";

export function Reminder({ enabled }: { enabled: boolean }) {
  const [time, setTime] = React.useState(
    () => localStorage.getItem(reminderKey) || "",
  );
  async function change(value: string) {
    try {
      if (
        value &&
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
    <section className="space-y-2 text-sm">
      <label className="flex items-center gap-2">
        <Checkbox
          checked={!!time}
          disabled={!enabled && !time}
          onCheckedChange={(checked) => void change(checked ? "09:00" : "")}
        />
        Remind me when concepts are due
      </label>
      {time && (
        <label>
          Daily at{" "}
          <Input
            className="rounded border border-line p-1"
            type="time"
            value={time}
            onChange={(e) => {
              if (e.target.value) void change(e.target.value);
            }}
          />
        </label>
      )}
      <p className="text-xs text-dim">
        Once a day while Mellon is running, for the active project. Requires
        desktop notifications and system permission.
      </p>
    </section>
  );
}
