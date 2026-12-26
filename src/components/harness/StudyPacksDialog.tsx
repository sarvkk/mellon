"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Code2,
  Download,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { StudyPackEditorForm } from "./StudyPackEditorForm";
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
import { patchUrlNavState, readUrlNavState } from "@/lib/url-nav-state";
import type { StoredStudyPack as PackItem } from "@/lib/study-packs-store";

export function StudyPacksDialog({
  open,
  onOpenChange,
  recipient, onLaunchPack,
  onOpenLiveLab,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipient: string;
  onLaunchPack: (pack: MellonStudyPack, prompt: string) => void;
  onOpenLiveLab?: (pack: MellonStudyPack) => void;
}) {
  const [packs, setPacks] = React.useState<PackItem[]>(() =>
    BUILT_IN_STUDY_PACKS.map((p) => ({ ...p, builtIn: true })),
  );
  const [selectedId, setSelectedId] = React.useState(() => {
    try { return localStorage.getItem("mellon-last-pack:v1") ?? ""; } catch { return ""; }
  });
  const [detail, setDetail] = React.useState(false);
  const [manage, setManage] = React.useState(false);
  React.useEffect(() => {
    if (!selectedId) return;
    try { localStorage.setItem("mellon-last-pack:v1", selectedId); } catch { /* Session only. */ }
  }, [selectedId]);
  const [revealedId, setRevealedId] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [difficultyFilter, setDifficultyFilter] = React.useState<"all" | "starter" | "practitioner" | "deep" | "research">(
    () => readUrlNavState().packDifficulty ?? "all",
  );
  React.useEffect(() => {
    if (!open) return;
    const fromUrl = readUrlNavState().packDifficulty;
    if (fromUrl) setDifficultyFilter(fromUrl);
  }, [open]);
  React.useEffect(() => {
    if (!open) return;
    patchUrlNavState({ panel: "packs", packDifficulty: difficultyFilter });
  }, [open, difficultyFilter]);
  const [view, setView] = React.useState<"browse" | "import" | "new" | PackItem>("browse");
  const importing = view === "import";
  const editing = view === "new" || typeof view === "object";
  const [importJson, setImportJson] = React.useState("");
  const [importError, setImportError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadPacks = React.useCallback((signal?: AbortSignal) => {
    return fetch("/api/packs", { signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { packs?: PackItem[] };
        if (Array.isArray(data.packs) && data.packs.length > 0 && !signal?.aborted) {
          setPacks(data.packs);
        }
      })
      .catch(() => {
        // Keep the local list if a refresh fails.
      });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loadPacks(controller.signal);
    return () => controller.abort();
  }, [open, loadPacks]);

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

  const revealBlindSpoilers = selected?.id === revealedId;

  const savePack = async (pack: MellonStudyPack) => {
    const res = await fetch("/api/packs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pack }),
    });
    const body = (await res.json().catch(() => ({}))) as { pack?: PackItem; error?: string };
    const saved = body.pack;
    if (!res.ok || !saved) throw new Error(body.error || "Failed to save study pack.");

    setPacks((current) => [saved, ...current.filter((p) => p.id !== saved.id)]);
    await loadPacks();
    setQuery("");
    setDifficultyFilter("all");
    setRevealedId(null);
    setSelectedId(saved.id);
    setDetail(true);
    setView("browse");
    toast.success(`${importing ? "Imported" : "Saved"} "${saved.title}"`);
  };

  const handleImportSubmit = async () => {
    const parsed = parseStudyPackJson(importJson);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    setImportError(null);
    try {
      await savePack(parsed.pack);
      setImportJson("");
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Failed to save study pack.");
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
      if (!res.ok) throw new Error();
      setDetail(false);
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
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Package className="h-4 w-4 text-brand" aria-hidden />
                {editing ? (view === "new" ? "New pack" : "Edit pack") : manage ? "Manage packs" : "Study packs"}
                {!editing && <span className="text-[11px] font-normal tabular-nums text-dim">
                  {packs.length}
                </span>}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {editing ? "Save this pack to your local library." : "Choose a study pack or open a local exercise."}
              </DialogDescription>
            </div>
            {!editing && (
              <div className="flex flex-wrap gap-2">
                <Button size="xs" variant="outline" onClick={() => {
                  setManage(!manage);
                  setView("browse");
                  setDetail(false);
                  setRevealedId(null);
                }}>{manage ? "Study packs" : "Manage packs"}</Button>
                {manage && <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setView(importing ? "browse" : "import")}
                >
                  <Upload className="h-3 w-3" aria-hidden />
                  {importing ? "Browse packs" : "Import pack"}
                </Button>}
                {manage && !importing && (
                  <Button type="button" size="xs" variant="outline" onClick={() => setView("new")}>
                    <Plus className="h-3 w-3" aria-hidden />
                    New pack
                  </Button>
                )}
              </div>
            )}
          </div>

          {view === "browse" && (
            <div className={cn("mt-2.5 flex-wrap items-center justify-between gap-2 md:flex", detail ? "hidden" : "flex")}>
              <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-canvas p-0.5">
                {(["all", "starter", "practitioner", "deep", "research"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={difficultyFilter === lvl}
                    onClick={() => setDifficultyFilter(lvl)}
                    className={cn(
                      "rounded-md px-2.5 py-0.5 text-[11px] capitalize transition-colors",
                      difficultyFilter === lvl
                        ? "bg-panel-2 text-ink"
                        : "text-dim hover:text-ink",
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-dim">Search packs<span className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-dim" aria-hidden />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search study packs"
                  placeholder="Title or tag"
                  className="h-7 border-line bg-canvas pl-7 text-[11.5px] text-ink"
                />
              </span></label>
            </div>
          )}
        </DialogHeader>

        {editing ? (
          <StudyPackEditorForm
            pack={view === "new" ? undefined : view}
            onSave={savePack}
            onCancel={() => setView("browse")}
          />
        ) : importing ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">
                  Import a <code className="text-[12px]">.mellon-pack.json</code> bundle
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
            <label htmlFor="pack-json" className="text-xs text-dim">Study pack JSON</label>
            <Textarea id="pack-json"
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
              <Button type="button" size="sm" variant="ghost" onClick={() => setView("browse")}>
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
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[320px_1fr] md:grid-rows-1">
            <div className={cn("min-h-0 overflow-y-auto border-line bg-canvas/45 p-2 md:block md:border-r", detail && "hidden")}>
              <div className="divide-y divide-line/60">
                {filtered.map((pack) => {
                  const active = selected?.id === pack.id;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => { setRevealedId(null); setSelectedId(pack.id); setDetail(true); }}
                      className={cn(
                        "w-full rounded-lg px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                        active
                          ? "bg-panel-2 text-ink"
                          : "hover:bg-panel-2/50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-[12.5px] font-medium", active ? "text-ink" : "text-ink/90")}>
                          {pack.title}
                        </span>
                        {!pack.builtIn && (
                          <span className="shrink-0 rounded border border-ok/40 bg-ok/15 px-1.5 py-px text-[9.5px] text-ink">
                            custom
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-dim">
                        {pack.tagline}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dim">
                        <span className="capitalize">{pack.difficulty}</span>
                        {pack.estimatedMinutes && (
                          <>
                            <span>~{pack.estimatedMinutes}m</span>
                          </>
                        )}
                        {pack.mode !== "crucible" && (
                          <>
                            <span>/{pack.mode}</span>
                          </>
                        )}
                        {pack.referee && (
                          <span className="ml-auto inline-flex items-center gap-1 text-ink">
                            <Code2 className="h-2.5 w-2.5 text-brand" aria-hidden />
                            {pack.referee.language === "python" ? "Python lab" : "Live lab"}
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

            {selected ? (
              <div key={selected.id} className={cn("min-h-0 flex-col md:flex", detail ? "flex" : "hidden")}>
                <Button size="sm" variant="ghost" className="self-start md:hidden" onClick={() => setDetail(false)}>Back to packs</Button>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-dim">
                        <span className="font-medium text-ink">
                          /{selected.mode}
                        </span>
                        <span className="capitalize">{selected.difficulty}</span>
                        {selected.quarantineMode && (
                          <>
                            <span>{selected.quarantineMode}</span>
                          </>
                        )}
                        {selected.estimatedMinutes && (
                          <>
                            <span>~{selected.estimatedMinutes} min</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-2 text-[16px] font-semibold text-ink">{selected.title}</h3>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-dim">{selected.tagline}</p>
                    </div>
                    {manage && !selected.builtIn && (
                      <div className="flex items-center gap-1">
                        <Button type="button" size="xs" variant="outline" onClick={() => setView(selected)}>
                          <Pencil className="h-3 w-3" aria-hidden />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          aria-label={`Delete ${selected.title}`}
                          title={`Delete ${selected.title}`}
                          onClick={() => void handleDeletePack(selected.id)}
                          className="shrink-0 text-danger hover:bg-danger/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </div>
                    )}
                  </div>

                  {selected.survivalSpec && (
                    <div className="space-y-2.5 text-[12px]">
                      {selected.kind === "crucible" && <div className="text-xs font-medium text-dim">Survival spec</div>}
                      <div>
                        <div className="font-medium text-ink">{selected.kind === "crucible" ? "Primitives" : "What you know"}</div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-dim">
                          {selected.survivalSpec.primitives.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="font-medium text-ink">{selected.kind === "crucible" ? "Hard Invariants" : "What must hold"}</div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-dim">
                          {selected.survivalSpec.invariants.map((inv) => (
                            <li key={inv}>{inv}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="font-medium text-ink">{selected.kind === "crucible" ? "Adversary Powers" : "Case to try"}</div>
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
                        <div className="text-xs font-medium text-dim">
                          {selected.quarantineMode === "blind" && !revealBlindSpoilers
                            ? `Blind Quarantine (${selected.concepts.length} canonical concepts hidden)`
                            : `Concepts (${selected.concepts.length})`}
                        </div>
                        {selected.quarantineMode === "blind" && (
                          <button
                            type="button"
                            onClick={() => setRevealedId(revealBlindSpoilers ? null : selected.id)}
                            className="font-mono text-xs text-ink hover:underline"
                          >
                            {revealBlindSpoilers ? "Re-hide spoilers" : "Peek spoilers"}
                          </button>
                        )}
                      </div>
                      {selected.quarantineMode === "blind" && !revealBlindSpoilers ? (
                        <div className="rounded-lg border border-dashed border-brand/30 bg-brand-soft/20 px-3 py-2.5 text-[11.5px] text-dim">
                          Try your own design before revealing the names.
                        </div>
                      ) : (
                        <div className="divide-y divide-line rounded-lg border border-line bg-canvas/55">
                          {selected.concepts.map((c) => (
                            <div key={c.label} className="px-3 py-2">
                              <div className="text-[12px] font-medium text-ink">{c.label}</div>
                              {c.summary && (
                                <p className="mt-0.5 text-[11.5px] leading-snug text-dim">
                                  {c.summary}
                                </p>
                              )}
                              {c.prompt && (
                                <p className="mt-1 text-[11px] italic leading-snug text-dim/85">
                                  Recall: {c.prompt}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!manage && <p className="px-5 pb-2 text-xs text-dim">Launching sends the exercise to {recipient}.{selected.referee && " The lab runs locally."}</p>}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-5 py-3">
                  {manage ? <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => handleExportPack(selected)}
                    title="Export .mellon-pack.json"
                    className="text-dim hover:text-ink"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    Export
                  </Button> : <div className="flex flex-wrap items-center gap-2">
                    {selected.referee && onOpenLiveLab && (
                      <Button
                        type="button"
                        size="sm"
                        variant="accent"
                        title="Runs locally without an API key"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenLiveLab(selected);
                        }}
                      >
                        <Code2 className="h-3.5 w-3.5 text-brand" aria-hidden />
                        Open live lab
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant={selected.referee ? "outline" : "accent"}
                      onClick={() => {
                        onOpenChange(false);
                        onLaunchPack(selected, buildPackLaunchPrompt(selected));
                      }}
                    >
                      <span>Launch pack</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </div>}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-[12px] text-dim">
                Select a study pack to inspect its survival spec.
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
