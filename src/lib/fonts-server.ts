import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { getMellonHome } from "./backup";
import { writeFileAtomic } from "./fs-atomic";

const execFileAsync = promisify(execFile);

export const MAX_CUSTOM_FONT_BYTES = 10 * 1024 * 1024; // 10 MiB

export type FontFormat = "woff2" | "woff" | "truetype" | "opentype";

export interface UploadedFont {
  id: string;
  family: string;
  fileName: string;
  format: FontFormat;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

const FONT_EXT_MAP: Record<string, { format: FontFormat; mimeType: string }> = {
  ".woff2": { format: "woff2", mimeType: "font/woff2" },
  ".woff": { format: "woff", mimeType: "font/woff" },
  ".ttf": { format: "truetype", mimeType: "font/ttf" },
  ".otf": { format: "opentype", mimeType: "font/otf" },
};

const SYSTEM_FONT_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedSystemFonts: { families: string[]; fetchedAt: number } | null = null;

export function getFontsDir(): string {
  return path.join(getMellonHome(), "fonts");
}

function getManifestPath(): string {
  return path.join(getFontsDir(), "manifest.json");
}

/**
 * Validates font file magic bytes so arbitrary files cannot be stored/served as fonts.
 */
export function hasValidFontSignature(buf: Buffer, format: FontFormat): boolean {
  if (buf.length < 4) return false;
  const tag = buf.subarray(0, 4).toString("ascii");
  if (format === "woff2") return tag === "wOF2";
  if (format === "woff") return tag === "wOFF";
  if (format === "opentype") return tag === "OTTO" || tag === "ttcf";
  // TrueType: 0x00010000, "true", or TrueType collection "ttcf"
  return (
    (buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00) ||
    tag === "true" ||
    tag === "ttcf"
  );
}

/**
 * Sanitizes a user-provided or filename-derived font family name for CSS @font-face.
 */
export function sanitizeFontFamilyName(raw: string): string {
  return raw
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/["'\\;{}<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export async function listUploadedFonts(): Promise<UploadedFont[]> {
  try {
    const raw = await fsp.readFile(getManifestPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UploadedFont =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as UploadedFont).id === "string" &&
        typeof (item as UploadedFont).family === "string" &&
        typeof (item as UploadedFont).fileName === "string",
    );
  } catch {
    return [];
  }
}

async function saveManifest(fonts: UploadedFont[]): Promise<void> {
  const dir = getFontsDir();
  await fsp.mkdir(dir, { recursive: true });
  await writeFileAtomic(getManifestPath(), JSON.stringify(fonts, null, 2));
}

export async function saveUploadedFont(input: {
  originalFileName: string;
  family?: string;
  buffer: Buffer;
}): Promise<{ ok: true; font: UploadedFont } | { ok: false; status: number; error: string }> {
  if (input.buffer.length === 0) {
    return { ok: false, status: 400, error: "Font file is empty." };
  }
  if (input.buffer.length > MAX_CUSTOM_FONT_BYTES) {
    return { ok: false, status: 413, error: "Font file exceeds the 10 MiB limit." };
  }

  const ext = path.extname(input.originalFileName).toLowerCase();
  const meta = FONT_EXT_MAP[ext];
  if (!meta) {
    return {
      ok: false,
      status: 415,
      error: "Unsupported font format. Upload a .woff2, .woff, .ttf, or .otf file.",
    };
  }

  if (!hasValidFontSignature(input.buffer, meta.format)) {
    return {
      ok: false,
      status: 400,
      error: `File contents do not match a valid ${ext} font header.`,
    };
  }

  const baseFamily = sanitizeFontFamilyName(input.family?.trim() || input.originalFileName);
  const family = baseFamily || "Custom Font";
  const id = `font-${crypto.randomBytes(6).toString("hex")}`;
  const fileName = `${id}${ext}`;
  const dir = getFontsDir();
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, fileName), input.buffer);

  const font: UploadedFont = {
    id,
    family,
    fileName,
    format: meta.format,
    mimeType: meta.mimeType,
    sizeBytes: input.buffer.length,
    createdAt: new Date().toISOString(),
  };

  const existing = await listUploadedFonts();
  // Replace any prior upload with the exact same family name so re-uploading updates cleanly
  const deduped = existing.filter((f) => f.family.toLowerCase() !== family.toLowerCase());
  const removed = existing.filter((f) => f.family.toLowerCase() === family.toLowerCase());
  for (const old of removed) {
    await fsp.unlink(path.join(dir, old.fileName)).catch(() => {});
  }

  await saveManifest([...deduped, font]);
  return { ok: true, font };
}

export async function deleteUploadedFont(id: string): Promise<boolean> {
  if (!/^font-[a-f0-9]+$/i.test(id)) return false;
  const existing = await listUploadedFonts();
  const target = existing.find((f) => f.id === id);
  if (!target) return false;
  const next = existing.filter((f) => f.id !== id);
  await fsp.unlink(path.join(getFontsDir(), target.fileName)).catch(() => {});
  await saveManifest(next);
  return true;
}

export async function readUploadedFontBinary(
  id: string,
): Promise<{ font: UploadedFont; buffer: Buffer } | null> {
  if (!/^font-[a-f0-9]+$/i.test(id)) return null;
  const existing = await listUploadedFonts();
  const font = existing.find((f) => f.id === id);
  if (!font) return null;
  try {
    const buffer = await fsp.readFile(path.join(getFontsDir(), font.fileName));
    return { font, buffer };
  } catch {
    return null;
  }
}

export async function buildUploadedFontsCss(): Promise<string> {
  const fonts = await listUploadedFonts();
  if (fonts.length === 0) return "/* No custom uploaded fonts */\n";
  return fonts
    .map((font) => {
      const safeFamily = font.family.replace(/["\\]/g, "");
      return `@font-face {\n  font-family: "${safeFamily}";\n  src: url("/api/fonts/${encodeURIComponent(font.id)}") format("${font.format}");\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: swap;\n}`;
    })
    .join("\n\n");
}

/**
 * Lists installed OS font families using `fc-list` (Linux/macOS with fontconfig).
 * Results are cached in memory for 5 minutes.
 */
export async function listSystemFontFamilies(): Promise<string[]> {
  if (cachedSystemFonts && Date.now() - cachedSystemFonts.fetchedAt < SYSTEM_FONT_CACHE_TTL_MS) {
    return cachedSystemFonts.families;
  }

  const families = new Set<string>();
  try {
    const { stdout } = await execFileAsync("fc-list", [":", "family"], {
      timeout: 2500,
      maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of stdout.split("\n")) {
      // fc-list can return comma-separated localized aliases per line
      const primary = line.split(",")[0]?.trim();
      if (!primary) continue;
      // Skip hidden/system-internal dot-prefixed families
      if (primary.startsWith(".")) continue;
      families.add(primary);
    }
  } catch {
    // fc-list not available (e.g. Windows or minimal container) — return empty list gracefully
  }

  const sorted = Array.from(families).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
  cachedSystemFonts = { families: sorted, fetchedAt: Date.now() };
  return sorted;
}
