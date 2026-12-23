"use client";

import {Select} from "@base-ui/react/select";
import {Check, ChevronDown} from "lucide-react";

export function StyledSelect({
  value,
  options,
  onValueChange,
  ariaLabel,
}: {
  value: string;
  options: { value: string; label: string; description?: string }[];
  onValueChange: (value: string) => void;
  ariaLabel: string;
}) {
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(String(next));
      }}
    >
      <Select.Trigger
        aria-label={ariaLabel}
        className="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-line bg-panel px-2.5 text-left text-[12px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
      >
        <Select.Value>
          <span className="truncate">{selected?.label ?? value}</span>
        </Select.Value>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-dim" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner side="bottom" align="start" sideOffset={4} className="z-[70]">
          <Select.Popup className="max-h-64 min-w-[var(--anchor-width)] overflow-y-auto rounded-lg border border-line bg-panel p-1 text-ink shadow-xl outline-none transition-[opacity,transform] duration-150 data-[starting-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[ending-style]:opacity-0">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-[12px] text-ink outline-none transition-colors data-[highlighted]:bg-panel-2 data-[selected]:font-medium"
              >
                <div className="min-w-0">
                  <Select.ItemText className="block truncate">{opt.label}</Select.ItemText>
                  {opt.description && (
                    <span className="block truncate text-[10.5px] font-normal text-dim">
                      {opt.description}
                    </span>
                  )}
                </div>
                <Select.ItemIndicator className="shrink-0 text-brand">
                  <Check className="h-3.5 w-3.5" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
