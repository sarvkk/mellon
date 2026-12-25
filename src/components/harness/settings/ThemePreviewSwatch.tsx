"use client";

export interface ThemeSwatchPalette {
  canvas: string;
  surface: string;
  sidebar: string;
  line: string;
  fg: string;
  brand: string;
  muted?: string;
  message?: string;
}

export type SpecimenViewMode = "split" | "dark" | "light";

function SpecimenPane({
  palette,
  modeLabel,
  compact = false,
}: {
  palette: ThemeSwatchPalette;
  modeLabel?: string;
  compact?: boolean;
}) {
  return (
    <div
      className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-3"
      style={{
        backgroundColor: palette.canvas,
        color: palette.fg,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium"
          style={{
            backgroundColor: palette.message ?? palette.surface,
            borderColor: palette.line,
            color: palette.brand,
          }}
        >
          /explain
        </span>
        {modeLabel && (
          <span className="font-mono text-[9.5px] uppercase tracking-wider opacity-55">
            {modeLabel}
          </span>
        )}
      </div>

      <div className="space-y-1">
        <p className="truncate text-[12px] font-medium leading-snug">
          Why KV caching stays O(n)
        </p>
        <p className="line-clamp-2 text-[11px] leading-relaxed" style={{ color: palette.muted ?? palette.fg }}>
          {compact
            ? "Reuse past K/V tensors instead of recomputing prefix tokens."
            : "Reuse past key/value projections across decode steps instead of recomputing the entire prefix on every token."}
        </p>
      </div>

      <div
        className="flex items-center justify-between gap-2 rounded-md border px-2 py-1"
        style={{
          backgroundColor: palette.message ?? palette.surface,
          borderColor: palette.line,
        }}
      >
        <code className="truncate font-mono text-[10px] opacity-80">
          cache[layer].push(k, v)
        </code>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
          style={{
            backgroundColor: palette.brand,
            color: palette.canvas,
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
    <div className="overflow-hidden rounded-xl border border-line bg-canvas">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-panel/70 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: darkPalette.brand }}
          />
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
                      ? "rounded px-2 py-0.5 text-[10.5px] font-medium bg-panel-2 text-ink"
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

      {effectiveMode === "split" && lightPalette ? (
        <div className="grid grid-cols-2 divide-x divide-line">
          <SpecimenPane palette={darkPalette} modeLabel="Dark" compact />
          <SpecimenPane palette={lightPalette} modeLabel="Light" compact />
        </div>
      ) : effectiveMode === "light" && lightPalette ? (
        <SpecimenPane palette={lightPalette} modeLabel="Light" />
      ) : (
        <SpecimenPane palette={darkPalette} modeLabel={lightPalette ? "Dark" : "Custom"} />
      )}
    </div>
  );
}

export function ThemeSwatchDots({
  darkPalette,
  lightPalette,
}: {
  darkPalette: ThemeSwatchPalette;
  lightPalette?: ThemeSwatchPalette;
}) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center -space-x-1">
      <span
        className="size-3.5 rounded-full border"
        style={{
          background: lightPalette
            ? `linear-gradient(135deg, ${darkPalette.canvas} 50%, ${lightPalette.canvas} 50%)`
            : darkPalette.canvas,
          borderColor: darkPalette.line,
        }}
      />
      <span
        className="size-3 rounded-full border border-canvas"
        style={{ backgroundColor: darkPalette.brand }}
      />
    </span>
  );
}

export function ThemePreviewSwatch({
  palette,
  altPalette,
}: {
  palette: ThemeSwatchPalette;
  /** Opposite color mode palette (light when viewing dark, dark when viewing light). */
  altPalette?: ThemeSwatchPalette;
}) {
  return (
    <div
      className="relative flex h-16 overflow-hidden rounded-md border"
      style={{ backgroundColor: palette.canvas, borderColor: palette.line }}
    >
      <div
        className="flex w-1/4 flex-col gap-1.5 border-r p-2"
        style={{ backgroundColor: palette.sidebar, borderColor: palette.line }}
      >
        <span className="h-1.5 w-4/5 rounded-full" style={{ backgroundColor: palette.brand }} />
        <span
          className="h-1 w-full rounded-full opacity-25"
          style={{ backgroundColor: palette.fg }}
        />
        <span
          className="h-1 w-2/3 rounded-full opacity-20"
          style={{ backgroundColor: palette.fg }}
        />
      </div>
      <div className="flex flex-1 flex-col justify-between p-2">
        <div className="space-y-1.5">
          <span
            className="block h-1.5 w-3/5 rounded-full opacity-75"
            style={{ backgroundColor: palette.fg }}
          />
          <span
            className="block h-1 w-4/5 rounded-full"
            style={{ backgroundColor: palette.muted ?? palette.fg }}
          />
        </div>
        <div
          className="flex items-center justify-between rounded border px-1.5 py-1"
          style={{ backgroundColor: palette.message ?? palette.surface, borderColor: palette.line }}
        >
          <span
            className="h-1 w-1/2 rounded-full opacity-30"
            style={{ backgroundColor: palette.fg }}
          />
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: palette.brand }} />
        </div>
      </div>

      {altPalette && (
        <div
          aria-hidden="true"
          title="Opposite color mode preview"
          className="flex w-6 shrink-0 flex-col justify-between border-l p-1"
          style={{
            backgroundColor: altPalette.canvas,
            borderColor: altPalette.line,
          }}
        >
          <span
            className="block h-1.5 w-full rounded-full"
            style={{ backgroundColor: altPalette.brand }}
          />
          <span
            className="block h-2.5 w-full rounded-xs border"
            style={{
              backgroundColor: altPalette.surface,
              borderColor: altPalette.line,
            }}
          />
          <span
            className="block h-1 w-3/4 rounded-full opacity-55"
            style={{ backgroundColor: altPalette.fg }}
          />
        </div>
      )}
    </div>
  );
}
