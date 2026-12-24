"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Code2,
  Download,
  Flame,
  Package,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  BUILT_IN_STUDY_PACKS,
  buildPackLaunchPrompt,
  parseStudyPackJson,
  serializeStudyPack,
  type MellonStudyPack,
} from "@/lib/study-packs";

interface PackItem extends MellonStudyPack {
  builtIn?: boolean;
  installedAt?: string;
}

export function StudyPacksDialog({
  open,
  onOpenChange,
  onLaunchPack,
  onOpenLiveLab,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLaunchPack: (pack: MellonStudyPack, prompt: string) => void;
  onOpenLiveLab?: (pack: MellonStudyPack) => void;
}) {
  const [packs, setPacks] = React.useState<PackItem[]>(() =>
    BUILT_IN_STUDY_PACKS.map((p) => ({ ...p, builtIn: true })),
  );
  const [selectedId, setSelectedId] = React.useState<string>(BUILT_IN_STUDY_PACKS[0]?.id ?? "");
  const [revealBlindSpoilers, setRevealBlindSpoilers] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [difficultyFilter, setDifficultyFilter] = React.useState<"all" | "practitioner" | "deep" | "research">("all");
  const [importing, setImporting] = React.useState(false);
  const [importJson, setImportJson] = React.useState("");
  const [importError, setImportError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadPacks = React.useCallback(async () => {
    try {
      const res = await fetch("/api/packs");
      if (!res.ok) return;
      const data = (await res.json()) as { packs?: PackItem[] };
      if (Array.isArray(data.packs) && data.packs.length > 0) {
        setPacks(data.packs);
      }
    } catch {
      // keep built-in fallback
    }
  }, []);

  React.useEffect(() => {
    if (open) {
      void loadPacks();
    }
  }, [open, loadPacks]);

  React.useEffect(() => {
    setRevealBlindSpoilers(false);
  }, [selectedId]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return packs.filter((p) => {
      if (difficultyFilter !== "all" && p.difficulty !== difficultyFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.tagline.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [packs, query, difficultyFilter]);

  const selected = React.useMemo(
    () => filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId],
  );

  const handleImportSubmit = async () => {
    const parsed = parseStudyPackJson(importJson);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    setImportError(null);
    try {
      const res = await fetch("/api/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack: parsed.pack }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setImportError(body.error || "Failed to save study pack.");
        return;
      }
      await loadPacks();
      setSelectedId(parsed.pack.id);
      setImporting(false);
      setImportJson("");
      toast.success(`Imported "${parsed.pack.title}"`);
    } catch {
      setImportError("Network error while saving study pack.");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImportJson(reader.result);
        setImportError(null);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleExportPack = (pack: MellonStudyPack) => {
    const blob = new Blob([serializeStudyPack(pack)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.id}.mellon-pack.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${pack.id}.mellon-pack.json`);
  };

  const handleDeletePack = async (id: string) => {
    try {
      const res = await fetch(`/api/packs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) return;
      await loadPacks();
      toast.success("Removed custom study pack");
    } catch {
      toast.error("Failed to remove study pack");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex h-[min(740px,88vh)] max-w-[1020px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[1020px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Package className="h-4 w-4 text-brand" />
                <span>Study &amp; Crucible Packs</span>
                <span className="font-mono text-[11px] font-normal tabular-nums text-dim">
                  {packs.length} packs
                </span>
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[11.5px] text-dim">
                Portable day-zero Crucible challenges and roadmaps. Launch one to seed your Knowledge Graph and start immediately.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant={importing ? "accent" : "outline"}
                onClick={() => setImporting((v) => !v)}
              >
                <Upload className="h-3 w-3" />
                {importing ? "Browse packs" : "Import .mellon-pack"}
              </Button>
            </div>
          </div>

          {!importing && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(["all", "practitioner", "deep", "research"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={difficultyFilter === lvl}
                    onClick={() => setDifficultyFilter(lvl)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] capitalize transition-colors",
                      difficultyFilter === lvl
                        ? "border-brand bg-brand-soft font-medium text-ink"
                        : "border-line bg-canvas text-dim hover:text-ink",
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-dim" aria-hidden />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search study packs"
                  placeholder="Search packs or tags…"
                  className="h-7 border-line bg-canvas pl-7 text-[11.5px] text-ink"
                />
              </div>
            </div>
          )}
        </DialogHeader>

        {importing ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">
                  Import a <code className="font-mono text-[12px]">.mellon-pack.json</code> bundle
                </h3>
                <p className="text-[11.5px] text-dim">
                  Paste pack JSON below or load a local file shared by a peer or repository.
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.mellon-pack.json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose JSON file
                </Button>
              </div>
            </div>
            <Textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              aria-label="Study pack JSON"
              placeholder='{"version":1,"id":"my-crucible","title":"...","tagline":"...","starterPrompt":"/crucible ..."}'
              className="min-h-[260px] flex-1 resize-none border-line bg-canvas font-mono text-[11.5px] text-ink"
            />
            {importError && (
              <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
                {importError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setImporting(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="accent"
                disabled={!importJson.trim()}
                onClick={() => void handleImportSubmit()}
              >
                Validate &amp; Install Pack
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(160px,38%)_minmax(220px,1fr)] md:grid-cols-[340px_1fr] md:grid-rows-1">
            <div className="min-h-0 overflow-y-auto border-b border-line bg-canvas/55 p-3 md:border-r md:border-b-0">
              <div className="space-y-1.5">
                {filtered.map((pack) => {
                  const active = selected?.id === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedId(pack.id)}
                      className={cn(
                        "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
                        active
                          ? "border-brand bg-brand-soft/45"
                          : "border-line bg-panel hover:border-line-strong",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-ink">{pack.title}</span>
                        <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-dim">
                        {pack.tagline}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-dim">
                        <span className="rounded border border-line bg-canvas px-1.5 py-0.5">
                          /{pack.mode}
                        </span>
                        <span className="rounded border border-line bg-canvas px-1.5 py-0.5 capitalize">
                          {pack.difficulty}
                        </span>
                        {pack.referee && (
                          <span className="inline-flex items-center gap-1 rounded border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-ink">
                            <Code2 className="h-2.5 w-2.5 text-brand" aria-hidden />
                            live lab
                          </span>
                        )}
                        {!pack.builtIn && (
                          <span className="rounded border border-ok/40 bg-ok/15 px-1.5 py-0.5 text-ink">
                            custom
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <p className="py-8 text-center text-[12px] text-dim">
                    No packs match your filter.
                  </p>
                )}
              </div>
            </div>

            <div className="min-h-0 overflow-y-auto p-5">
              {selected ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-brand-soft px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink">
                          /{selected.mode}
                        </span>
                        {selected.quarantineMode && (
                          <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[10.5px] text-dim">
                            {selected.quarantineMode}
                          </span>
                        )}
                        {selected.estimatedMinutes && (
                          <span className="font-mono text-[10.5px] text-dim">
                            ~{selected.estimatedMinutes} min
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-[16px] font-semibold text-ink">{selected.title}</h3>
                      <p className="mt-1 text-[12.5px] text-dim">{selected.tagline}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => handleExportPack(selected)}
                        title="Export .mellon-pack.json"
                      >
                        <Download className="h-3 w-3" />
                        Export
                      </Button>
                      {!selected.builtIn && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          aria-label={`Delete ${selected.title}`}
                          title={`Delete ${selected.title}`}
                          onClick={() => void handleDeletePack(selected.id)}
                          className="text-danger hover:bg-danger/10"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden />
                        </Button>
                      )}
                    </div>
                  </div>

                  {selected.survivalSpec && (
                    <div className="space-y-2.5 rounded-lg border border-line bg-canvas/70 p-3.5 text-[12px]">
                      <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                        Survival Spec
                      </div>
                      <div>
                        <div className="font-medium text-ink">Primitives</div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-dim">
                          {selected.survivalSpec.primitives.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="font-medium text-ink">Hard Invariants</div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-dim">
                          {selected.survivalSpec.invariants.map((inv) => (
                            <li key={inv}>{inv}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="font-medium text-ink">Adversary Powers</div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-dim">
                          {selected.survivalSpec.adversaryPowers.map((adv) => (
                            <li key={adv}>{adv}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {selected.concepts.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-dim">
                          {selected.quarantineMode === "blind" && !revealBlindSpoilers
                            ? `Blind Quarantine (${selected.concepts.length} canonical concepts hidden)`
                            : `Concepts & Pre-Baked Recall Prompts (${selected.concepts.length})`}
                        </div>
                        {selected.quarantineMode === "blind" && (
                          <button
                            type="button"
                            onClick={() => setRevealBlindSpoilers((v) => !v)}
                            className="font-mono text-[10.5px] text-brand hover:underline"
                          >
                            {revealBlindSpoilers ? "Re-hide spoilers" : "Peek spoilers"}
                          </button>
                        )}
                      </div>
                      {selected.quarantineMode === "blind" && !revealBlindSpoilers ? (
                        <div className="rounded-lg border border-dashed border-brand/30 bg-brand-soft/25 px-3 py-2.5 text-[11.5px] text-dim">
                          Canonical terminology is withheld until Phase 3 unmasking so you can reinvent the mechanism from raw primitives first.
                        </div>
                      ) : (
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {selected.concepts.map((c) => (
                            <div
                              key={c.label}
                              className="rounded-md border border-line bg-canvas/60 px-2.5 py-2"
                            >
                              <div className="text-[12px] font-medium text-ink">{c.label}</div>
                              {c.summary && (
                                <div className="mt-0.5 text-[11px] leading-snug text-dim">
                                  {c.summary}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
                    {selected.referee && onOpenLiveLab && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenLiveLab(selected);
                        }}
                      >
                        <Code2 className="h-3.5 w-3.5 text-brand" />
                        Open live lab (no API needed)
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={() => {
                        onOpenChange(false);
                        onLaunchPack(selected, buildPackLaunchPrompt(selected));
                      }}
                    >
                      <span>Launch pack</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-dim">Select a pack to inspect its survival spec.</p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
