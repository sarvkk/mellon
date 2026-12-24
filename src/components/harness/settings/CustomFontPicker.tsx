"use client";

import * as React from "react";
import { Check, ChevronDown, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { resolveReadingFontCss } from "./useThemeManagement";

interface UploadedFontItem {
  id: string;
  family: string;
  fileName: string;
  format: string;
  sizeBytes: number;
  createdAt: string;
}

interface CustomFontPickerProps {
  value: string;
  onChange: (family: string) => void;
}

function refreshCustomFontsStylesheet() {
  const link = document.getElementById("mellon-custom-fonts-css") as HTMLLinkElement | null;
  if (link) {
    link.href = `/api/fonts/css?v=${Date.now()}`;
  } else {
    const next = document.createElement("link");
    next.id = "mellon-custom-fonts-css";
    next.rel = "stylesheet";
    next.href = `/api/fonts/css?v=${Date.now()}`;
    document.head.appendChild(next);
  }
}

/**
 * Checks whether a font family resolves to a distinct glyph width compared to
 * generic browser fallbacks, or is confirmed loaded via the Font Loading API.
 */
function probeFontAvailable(familyName: string): boolean {
  const primary = familyName.split(",")[0]?.trim().replace(/^["']|["']$/g, "");
  if (!primary) return false;
  if (typeof document === "undefined") return false;

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const sample = "mmmmmmmmmmlli1234567890QWERTY";
    const bases = ["monospace", "sans-serif", "serif"] as const;
    for (const base of bases) {
      ctx.font = `48px ${base}`;
      const baseWidth = ctx.measureText(sample).width;
      ctx.font = `48px "${primary.replace(/"/g, "")}", ${base}`;
      const testWidth = ctx.measureText(sample).width;
      if (Math.abs(testWidth - baseWidth) > 0.5) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CustomFontPicker({ value, onChange }: CustomFontPickerProps) {
  const [uploaded, setUploaded] = React.useState<UploadedFontItem[]>([]);
  const [systemFonts, setSystemFonts] = React.useState<string[]>([]);
  const [loadingList, setLoadingList] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [fontVersion, setFontVersion] = React.useState(0);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const loadFonts = React.useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/fonts");
      if (!res.ok) return;
      const data = (await res.json()) as {
        uploaded?: UploadedFontItem[];
        system?: string[];
      };
      setUploaded(Array.isArray(data.uploaded) ? data.uploaded : []);
      setSystemFonts(Array.isArray(data.system) ? data.system : []);
    } catch {
      // ignore offline/transient errors
    } finally {
      setLoadingList(false);
    }
  }, []);

  React.useEffect(() => {
    void loadFonts();
  }, [loadFonts]);

  // Close dropdown on outside click
  React.useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [pickerOpen]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/fonts", { method: "POST", body: formData });
      const data = (await res.json()) as { font?: UploadedFontItem; error?: string };
      if (!res.ok || !data.font) {
        toast.error(data.error || "Could not import font.");
        return;
      }

      refreshCustomFontsStylesheet();
      await loadFonts();
      onChange(data.font.family);

      if (typeof document !== "undefined" && document.fonts) {
        await document.fonts.load(`16px "${data.font.family}"`).catch(() => {});
      }
      setFontVersion((v) => v + 1);
      toast.success(`Imported "${data.font.family}"`);
    } catch {
      toast.error("Failed to upload font file.");
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteUploaded = async (font: UploadedFontItem) => {
    try {
      const res = await fetch(`/api/fonts?id=${encodeURIComponent(font.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Could not remove font.");
        return;
      }
      refreshCustomFontsStylesheet();
      setUploaded((prev) => prev.filter((item) => item.id !== font.id));
      if (value.trim().toLowerCase() === font.family.toLowerCase()) {
        onChange("");
      }
      setFontVersion((v) => v + 1);
      toast.success(`Removed "${font.family}"`);
    } catch {
      toast.error("Failed to remove font.");
    }
  };

  const trimmedValue = value.trim();
  const primaryFamily = trimmedValue.split(",")[0]?.trim().replace(/^["']|["']$/g, "") ?? "";

  const isUploadedMatch = uploaded.some(
    (f) => f.family.toLowerCase() === primaryFamily.toLowerCase(),
  );
  const isSystemMatch = systemFonts.some(
    (f) => f.toLowerCase() === primaryFamily.toLowerCase(),
  );

  const [resolvedStatus, setResolvedStatus] = React.useState<"empty" | "loaded" | "fallback">(
    "empty",
  );

  React.useEffect(() => {
    if (!primaryFamily) {
      setResolvedStatus("empty");
      return;
    }
    if (isUploadedMatch || isSystemMatch) {
      setResolvedStatus("loaded");
      return;
    }
    let cancelled = false;
    const check = () => {
      if (cancelled) return;
      setResolvedStatus(probeFontAvailable(primaryFamily) ? "loaded" : "fallback");
    };
    check();
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(check);
    }
    return () => {
      cancelled = true;
    };
  }, [primaryFamily, isUploadedMatch, isSystemMatch, fontVersion]);

  const query = search.trim().toLowerCase();
  const filteredUploaded = query
    ? uploaded.filter((f) => f.family.toLowerCase().includes(query))
    : uploaded;
  const filteredSystem = (
    query ? systemFonts.filter((f) => f.toLowerCase().includes(query)) : systemFonts
  ).slice(0, 80);

  return (
    <div ref={containerRef} className="space-y-2.5 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <input
            type="text"
            aria-label="Custom reading font family"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onFocus={() => setPickerOpen(true)}
            placeholder="Type a font name or browse installed fonts…"
            className="h-8 w-full rounded-md border border-line bg-panel pr-8 pl-2.5 text-[12px] text-ink outline-none placeholder:text-dim focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
          />
          <button
            type="button"
            aria-label="Browse installed and imported fonts"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((prev) => !prev)}
            className="absolute top-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded text-dim hover:bg-panel-2 hover:text-ink"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", pickerOpen && "rotate-180")} />
          </button>

          {pickerOpen && (
            <div className="absolute right-0 left-0 z-30 mt-1 overflow-hidden rounded-lg border border-line bg-panel shadow-lg">
              <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-dim" />
                <input
                  type="text"
                  aria-label="Filter font list"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    systemFonts.length > 0
                      ? `Search ${systemFonts.length} installed fonts…`
                      : "Filter fonts…"
                  }
                  className="w-full bg-transparent text-[11.5px] text-ink outline-none placeholder:text-dim"
                />
              </div>
              <div className="max-h-56 overflow-y-auto p-1">
                {filteredUploaded.length > 0 && (
                  <div className="mb-1">
                    <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-dim">
                      Imported fonts
                    </div>
                    {filteredUploaded.map((font) => {
                      const active = primaryFamily.toLowerCase() === font.family.toLowerCase();
                      return (
                        <div
                          key={font.id}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[12px]",
                            active ? "bg-brand-soft text-ink" : "hover:bg-panel-2 text-ink",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onChange(font.family);
                              setPickerOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className="truncate"
                              style={{ fontFamily: `"${font.family}", sans-serif` }}
                            >
                              {font.family}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-dim">
                              {formatBytes(font.sizeBytes)}
                            </span>
                            {active && <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-brand" />}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${font.family}`}
                            onClick={() => void handleDeleteUploaded(font)}
                            className="rounded p-1 text-dim hover:bg-canvas hover:text-danger"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div>
                  <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-dim">
                    Installed on this machine
                  </div>
                  {loadingList && systemFonts.length === 0 ? (
                    <p className="px-2 py-2 text-[11.5px] text-dim">Scanning system fonts…</p>
                  ) : filteredSystem.length === 0 ? (
                    <p className="px-2 py-2 text-[11.5px] text-dim">
                      {query
                        ? `No installed font matches "${search}".`
                        : "No system font list detected — type a family name or upload a font file."}
                    </p>
                  ) : (
                    filteredSystem.map((family) => {
                      const active = primaryFamily.toLowerCase() === family.toLowerCase();
                      return (
                        <button
                          key={family}
                          type="button"
                          onClick={() => {
                            onChange(family);
                            setPickerOpen(false);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12px]",
                            active ? "bg-brand-soft text-ink" : "text-ink hover:bg-panel-2",
                          )}
                        >
                          <span
                            className="truncate"
                            style={{ fontFamily: `"${family.replace(/"/g, "")}", sans-serif` }}
                          >
                            {family}
                          </span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".woff2,.woff,.ttf,.otf"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 text-[11.5px] font-medium text-ink transition-colors hover:bg-panel-2 disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5 text-dim" />
          {uploading ? "Importing…" : "Upload font"}
        </button>
      </div>

      {/* Live Preview */}
      <div className="rounded-lg border border-line bg-panel/70 px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-medium uppercase tracking-wider text-dim">
            Live preview
          </span>
          {resolvedStatus === "loaded" ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ok">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden />
              {isUploadedMatch ? "Imported font active" : "Installed font active"}
            </span>
          ) : resolvedStatus === "fallback" ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-dim">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
              Not detected — using Geist fallback
            </span>
          ) : (
            <span className="text-[11px] text-dim">Pick a system font or upload .woff2 / .ttf</span>
          )}
        </div>
        <p
          className="text-[14px] leading-relaxed text-ink"
          style={{ fontFamily: resolveReadingFontCss("custom", value) }}
        >
          Friction during learning is not what makes studying hard — it is what builds transfer.
          Explain why <code className="font-mono text-[0.88em]">O(log n)</code> beats linear scan
          before checking the proof.
        </p>
      </div>
    </div>
  );
}
