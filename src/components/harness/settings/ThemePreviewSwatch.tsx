"use client";

export interface ThemeSwatchPalette {
  canvas: string;
  surface: string;
  sidebar: string;
  line: string;
  fg: string;
  brand: string;
  muted: string;
  message: string;
  brandContrast: string;
}

export type SpecimenViewMode = "split" | "dark" | "light";

function SpecimenPane({
  palette,
  modeLabel,
  compact = false,
}: {
  palette: ThemeSwatchPalette;
  modeLabel: string;
  compact?: boolean;
}) {
  return (
    <div
      className="flex min-h-36 min-w-0 flex-1 flex-col justify-between gap-2.5 p-3.5"
      style={{
        backgroundColor: palette.canvas,
        color: palette.fg,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium"
          style={{
            backgroundColor: palette.message,
            borderColor: palette.line,
            color: palette.brand,
          }}
        >
          /explain
        </span>
        <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
          {modeLabel}
        </span>
      </div>

      <div className="space-y-1">
        <p className="text-[13px] font-semibold leading-snug">
          How does a KV cache work?
        </p>
        <p className="line-clamp-2 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
          {compact
            ? "Reuse keys and values from earlier tokens."
            : "Each new token can reuse the keys and values computed for earlier tokens."}
        </p>
      </div>

      <div
        className="flex items-center justify-between gap-2 rounded-md border px-2 py-1"
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.line,
        }}
      >
        <code className="truncate font-mono text-[10px]">
          cache[layer].push(k, v)
        </code>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
          style={{
            backgroundColor: palette.brand,
            color: palette.brandContrast,
          }}
        >
          Next
        </span>
      </div>
    </div>
  );
}

export function ThemeLiveSpecimen({
  label,
  isPreviewing,
  darkPalette,
  lightPalette,
  viewMode,
  onViewModeChange,
}: {
  label: string;
  isPreviewing: boolean;
  darkPalette: ThemeSwatchPalette;
  lightPalette?: ThemeSwatchPalette;
  viewMode: SpecimenViewMode;
  onViewModeChange: (mode: SpecimenViewMode) => void;
}) {
  const effectiveMode: SpecimenViewMode = lightPalette ? viewMode : "dark";

  return (
    <div className="@container overflow-hidden rounded-xl border border-line bg-canvas">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[11.5px] font-medium text-ink">{label}</span>
          {isPreviewing && (
            <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-dim">
              Preview
            </span>
          )}
        </div>
        {lightPalette && (
          <div
            role="group"
            aria-label="Theme specimen mode"
            className="inline-flex rounded-md border border-line bg-canvas p-0.5"
          >
            {(
              [
                { id: "split", text: "Split", aria: "Preview split dark and light" },
                { id: "dark", text: "Dark", aria: "Preview dark palette" },
                { id: "light", text: "Light", aria: "Preview light palette" },
              ] as const
            ).map((opt) => {
              const active = effectiveMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-label={opt.aria}
                  aria-pressed={active}
                  onClick={() => onViewModeChange(opt.id)}
                  className={
                    active
                      ? "rounded px-2 py-0.5 text-[10.5px] font-medium bg-brand-soft text-brand"
                      : "rounded px-2 py-0.5 text-[10.5px] text-dim transition-colors hover:text-ink"
                  }
                >
                  {opt.text}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div>
        {effectiveMode === "split" && lightPalette ? (
          <div className="grid divide-y divide-line @md:grid-cols-2 @md:divide-x @md:divide-y-0">
            <SpecimenPane palette={darkPalette} modeLabel="Dark" compact />
            <SpecimenPane palette={lightPalette} modeLabel="Light" compact />
          </div>
        ) : effectiveMode === "light" && lightPalette ? (
          <SpecimenPane palette={lightPalette} modeLabel="Light" />
        ) : (
          <SpecimenPane palette={darkPalette} modeLabel={lightPalette ? "Dark" : "Custom"} />
        )}
      </div>
    </div>
  );
}

export function ThemePreviewSwatch({
  palette,
}: {
  palette: ThemeSwatchPalette;
}) {
  return (
    <div
      aria-hidden="true"
      className="relative flex h-16 w-full overflow-hidden rounded-md border"
      style={{ backgroundColor: palette.canvas, borderColor: palette.line }}
    >
      <div
        className="flex w-1/4 flex-col gap-1.5 border-r p-2"
        style={{ backgroundColor: palette.sidebar, borderColor: palette.line }}
      >
        <span className="h-1.5 w-4/5 rounded-full" style={{ backgroundColor: palette.brand }} />
        <span
          className="h-1 w-full rounded-full opacity-40"
          style={{ backgroundColor: palette.fg }}
        />
        <span
          className="h-1 w-2/3 rounded-full opacity-30"
          style={{ backgroundColor: palette.fg }}
        />
      </div>
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2">
        <div className="space-y-1.5">
          <span
            className="block h-1.5 w-3/5 rounded-full opacity-75"
            style={{ backgroundColor: palette.fg }}
          />
          <span
            className="block h-1 w-4/5 rounded-full opacity-70"
            style={{ backgroundColor: palette.muted }}
          />
        </div>
        <div
          className="flex items-center justify-between rounded border px-1.5 py-1"
          style={{ backgroundColor: palette.surface, borderColor: palette.line }}
        >
          <span
            className="h-2 w-1/2 rounded-sm"
            style={{ backgroundColor: palette.message }}
          />
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: palette.brand }} />
        </div>
      </div>
    </div>
  );
}
