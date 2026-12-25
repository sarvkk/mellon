export const THEME_CHANGE_EVENT = "mellon-theme-change";

function mix(base: string, tint: string, weight: number) {
  return "#" + [1, 3, 5].map((i) => {
    const a = parseInt(base.slice(i, i + 2), 16);
    const b = parseInt(tint.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * weight).toString(16).padStart(2, "0");
  }).join("");
}

export function themeDetails(canvas: string, surface: string, fg: string, brand: string) {
  return {
    line: mix(canvas, fg, 0.15),
    muted: mix(surface, fg, 0.73),
    message: mix(surface, brand, 0.18),
  };
}

// The first paint and the Settings previews use the same palette.
function palette(
  canvas: string,
  surface: string,
  sidebar: string,
  line: string,
  fg: string,
  brand: string,
  brandContrast?: string,
) {
  return { ...themeDetails(canvas, surface, fg, brand), canvas, surface, sidebar, line, fg, brand, brandContrast };
}

export const THEME_PRESETS = [
  {
    id: "mellon", label: "Mellon", radius: 10,
    dark: palette("#090b0e", "#111419", "#0d1015", "#2a2e34", "#f5f6f7", "#d5f46a", "#151910"),
    light: palette("#fafbf7", "#f0f3eb", "#f0f3eb", "#d9ddd4", "#171b15", "#537008", "#ffffff"),
  },
  {
    id: "slate", label: "Slate", radius: 8,
    dark: palette("#12151a", "#191e25", "#161b22", "#2b3441", "#e1e7ef", "#83bded"),
    light: palette("#f4f6f9", "#ffffff", "#eaf0f7", "#cdd7e3", "#182331", "#245f99"),
  },
  {
    id: "true-dark", label: "True Dark", radius: 5,
    dark: palette("#000000", "#0d0d0d", "#060606", "#292929", "#f5f5f5", "#78b7ff"),
    light: palette("#fafafa", "#ffffff", "#eeeeee", "#d2d2d2", "#161616", "#1f5f9e"),
  },
  {
    id: "t3-chat", label: "T3 Chat", radius: 12,
    dark: palette("#20151f", "#30202d", "#291925", "#503247", "#f9e8f2", "#ff98c8"),
    light: palette("#fdf5fa", "#fffafd", "#f7e5f0", "#e6c5d9", "#38172e", "#9c245f"),
  },
  {
    id: "grove", label: "Grove", radius: 9,
    dark: palette("#0d1a16", "#162b22", "#10231c", "#2e493d", "#e2f1e7", "#85d8a3"),
    light: palette("#f2f7ef", "#fcfff9", "#e2efdf", "#bed5c3", "#162e20", "#22623d"),
  },
  {
    id: "ocean", label: "Ocean", radius: 7,
    dark: palette("#071824", "#0f293a", "#0a2030", "#21465a", "#e0f4ff", "#57d5e6"),
    light: palette("#eff9fc", "#f9feff", "#d9eff5", "#b5d7e1", "#102f42", "#006478"),
  },
  {
    id: "ember", label: "Ember", radius: 6,
    dark: palette("#211612", "#32221b", "#2a1c16", "#50382c", "#f9eade", "#ffa372"),
    light: palette("#fff6ec", "#fffcf7", "#f7e8d8", "#e5cbb4", "#3c2115", "#993f16"),
  },
  {
    id: "iris", label: "Iris", radius: 10,
    dark: palette("#171425", "#241f36", "#1d192d", "#40395a", "#eeeaff", "#bfabff"),
    light: palette("#f6f4ff", "#fdfcff", "#ebe6fc", "#d4c9ef", "#241941", "#613ca8"),
  },
];

export const presetStyles = THEME_PRESETS.flatMap(({ id, dark, light, radius }) =>
  [light, dark].map((p, index) => {
    const selector = index ? ":root.dark" : ":root:not(.dark)";
    return `${selector}[data-theme="${id}"] {
      --bg:${p.canvas}; --surface:${p.surface}; --sidebar:${p.sidebar};
      --line-base:${p.line}; --fg-muted:${p.muted}; --message-bg:${p.message}; --fg:${p.fg}; --brand:${p.brand};
      --brand-contrast:${p.brandContrast ?? (index ? p.canvas : "#ffffff")}; --radius:${radius / 16}rem;
    }`;
  }),
).join("\n");
