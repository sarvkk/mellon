export const DEFAULT_BORDER_CONTRAST = 100;
export const THEME_CHANGE_EVENT = "mellon-theme-change";

function mix(base: string, tint: string, weight: number) {
  return "#" + [1, 3, 5].map((i) => {
    const a = parseInt(base.slice(i, i + 2), 16);
    const b = parseInt(tint.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * weight).toString(16).padStart(2, "0");
  }).join("");
}

function luminance(hex: string) {
  const linear = (i: number) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

export function contrastRatio(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function accentForeground(brand: string) {
  return contrastRatio(brand, "#ffffff") >= contrastRatio(brand, "#000000") ? "#ffffff" : "#000000";
}

export function themeDetails(canvas: string, surface: string, fg: string, brand: string) {
  return {
    line: mix(canvas, fg, 0.15),
    muted: mix(surface, fg, luminance(surface) > 0.5 ? 0.76 : 0.7),
    message: mix(surface, brand, 0.13),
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
  brandContrast = "#ffffff",
) {
  return { ...themeDetails(canvas, surface, fg, brand), canvas, surface, sidebar, line, fg, brand, brandContrast };
}

export const THEME_PRESETS = [
  {
    id: "mellon", label: "Mellon", radius: 10,
    dark: palette("#090b0e", "#16191e", "#1a1d22", "#33383f", "#edf0ed", "#d5f46a", "#151910"),
    light: palette("#fafbf7", "#ffffff", "#eef1e8", "#cdd4c3", "#20251b", "#4c6510"),
  },
  {
    id: "slate", label: "Slate", radius: 8,
    dark: palette("#10151d", "#1a2230", "#141c27", "#354357", "#e5ebf4", "#93c5fc", "#101b2b"),
    light: palette("#f5f7fa", "#ffffff", "#eaf0f6", "#c6d1df", "#1c2839", "#255b94"),
  },
  {
    id: "true-dark", label: "True Dark", radius: 5,
    // Neutral grays over black, like T3 Code. The accent stays out of message bubbles.
    dark: {
      ...palette("#000000", "#161616", "#111111", "#292929", "#f5f5f5", "#8aa9ff", "#0b1430"),
      muted: "#a3a3a3", message: "#1e1e1e",
    },
    light: palette("#fafafa", "#ffffff", "#eeeeee", "#cecece", "#1b1b1b", "#195997"),
  },
  {
    id: "t3-chat", label: "T3 Chat", radius: 12,
    dark: palette("#20151f", "#30212e", "#281b26", "#56394e", "#f7eaf2", "#f9a2cc", "#311023"),
    light: palette("#fcf5f9", "#fffcfe", "#f6e8f0", "#e0c4d5", "#3b2032", "#922357"),
  },
  {
    id: "grove", label: "Grove", radius: 9,
    dark: palette("#0c1916", "#162a23", "#11211c", "#335044", "#e2efe9", "#87d9ac", "#0b241a"),
    light: palette("#f3f8f3", "#fcfffc", "#e4f0e6", "#bfd4c4", "#183127", "#196143"),
  },
  {
    id: "ocean", label: "Ocean", radius: 7,
    dark: palette("#081823", "#112838", "#0b1f2d", "#2b495d", "#e1f2fa", "#6bd7e8", "#07202b"),
    light: palette("#f1f9fc", "#fbfeff", "#e0f0f5", "#bbd6e0", "#143141", "#005e71"),
  },
  {
    id: "ember", label: "Ember", radius: 6,
    dark: palette("#201613", "#31231d", "#281c17", "#563e32", "#f7ebe2", "#ffaf80", "#2c150b"),
    light: palette("#fdf7ef", "#fffdfa", "#f6ebdd", "#dfc9b4", "#39251c", "#963e18"),
  },
  {
    id: "iris", label: "Iris", radius: 10,
    dark: palette("#181526", "#262136", "#1e1a2d", "#463e60", "#efeaff", "#c6b3ff", "#21173a"),
    light: palette("#f7f5fe", "#fefeff", "#ede9fa", "#d2cae8", "#292140", "#603aa5"),
  },
];

export const presetStyles = THEME_PRESETS.flatMap(({ id, dark, light, radius }) =>
  [light, dark].map((p, index) => {
    const selector = index ? ":root.dark" : ":root:not(.dark)";
    return `${selector}[data-theme="${id}"] {
      --bg:${p.canvas}; --surface:${p.surface}; --sidebar:${p.sidebar};
      --line-base:${p.line}; --fg-muted:${p.muted}; --message-bg:${p.message}; --fg:${p.fg}; --brand:${p.brand};
      --brand-contrast:${p.brandContrast}; --radius:${radius / 16}rem;
    }`;
  }),
).join("\n");
