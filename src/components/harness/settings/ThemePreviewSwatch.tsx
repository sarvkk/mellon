"use client";

export interface ThemeSwatchPalette {
  canvas: string;
  surface: string;
  sidebar: string;
  line: string;
  fg: string;
  brand: string;
}

export function ThemePreviewSwatch({ palette }: { palette: ThemeSwatchPalette }) {
  return (
    <div
      className="flex h-16 overflow-hidden rounded-md border"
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
            className="block h-1 w-4/5 rounded-full opacity-30"
            style={{ backgroundColor: palette.fg }}
          />
        </div>
        <div
          className="flex items-center justify-between rounded border px-1.5 py-1"
          style={{ backgroundColor: palette.surface, borderColor: palette.line }}
        >
          <span
            className="h-1 w-1/2 rounded-full opacity-30"
            style={{ backgroundColor: palette.fg }}
          />
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: palette.brand }} />
        </div>
      </div>
    </div>
  );
}
