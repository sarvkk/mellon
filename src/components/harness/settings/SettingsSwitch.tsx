"use client";

import { Switch } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";

export function SettingsSwitch({
  checked,
  onCheckedChange,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-panel",
        checked ? "border-brand bg-brand" : "border-line-strong bg-panel-2",
      )}
    >
      <Switch.Thumb
        className={cn(
          "pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform",
          checked ? "translate-x-[18px] bg-brand-contrast" : "translate-x-[2px] bg-dim",
        )}
      />
    </Switch.Root>
  );
}
