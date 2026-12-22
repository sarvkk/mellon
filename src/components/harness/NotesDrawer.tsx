"use client";

import * as React from "react";
import { BookMarked, Copy, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface StudyNoteItem {
  name: string;
  title: string;
  updatedAt: string;
  content: string;
}

export function NotesDrawer({
  open,
  onOpenChange,
  projectPath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectPath?: string;
}) {
  const [notes, setNotes] = React.useState<StudyNoteItem[]>([]);
  const [dir, setDir] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selectedName, setSelectedName] = React.useState<string | null>(null);

  const loadNotes = React.useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (projectPath) params.set("path", projectPath);
    const url = params.toString() ? `/api/projects/notes?${params}` : "/api/projects/notes";
    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { dir?: string; notes?: StudyNoteItem[] } | null) => {
        const list = Array.isArray(data?.notes) ? data.notes : [];
        setNotes(list);
        setDir(data?.dir ?? "");
        setSelectedName((cur) => (cur && list.some((n) => n.name === cur) ? cur : list[0]?.name ?? null));
      })
      .catch(() => {
        toast.error("Could not load study notes.");
      })
      .finally(() => setLoading(false));
  }, [projectPath]);

  React.useEffect(() => {
    if (open) loadNotes();
  }, [open, loadNotes]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.name.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q),
    );
  }, [notes, query]);

  const selected = filtered.find((n) => n.name === selectedName) ?? filtered[0] ?? null;

  return (
    <Drawer open={open} onOpenChange={onOpenChange} swipeDirection="right">
      <DrawerContent className="border-line bg-panel text-ink sm:max-w-2xl">
        <DrawerHeader className="border-b border-line pb-3">
          <div className="flex items-center justify-between gap-2">
            <DrawerTitle className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <BookMarked className="h-4 w-4 text-brand" />
              <span>Study notes</span>
              <span className="font-mono text-[11px] font-normal tabular-nums text-dim">
                ({notes.length})
              </span>
            </DrawerTitle>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={loadNotes}
              disabled={loading}
              className="text-dim hover:text-ink"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
          <DrawerDescription className="truncate font-mono text-[11px] text-dim">
            {dir || "Saved via save_note in <project>/.mellon/notes/"}
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter notes by title or text…"
              className="h-8 border-line bg-canvas pl-8 text-xs text-ink"
            />
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-line bg-canvas/40 p-8 text-center">
              <BookMarked className="h-5 w-5 text-dim/70" />
              <p className="mt-2 text-[13px] font-medium text-ink">
                {notes.length === 0 ? "No saved study notes yet" : "No notes match that filter"}
              </p>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Ask Mellon to save a summary or flashcard set with <code className="font-mono">save_note</code>.
              </p>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
              <div className="space-y-1 overflow-y-auto pr-1">
                {filtered.map((note) => {
                  const active = selected?.name === note.name;
                  return (
                    <button
                      key={note.name}
                      type="button"
                      onClick={() => setSelectedName(note.name)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? "border-brand/50 bg-panel-2 text-ink"
                          : "border-transparent bg-canvas/40 text-dim hover:bg-panel-2/60 hover:text-ink"
                      }`}
                    >
                      <div className="truncate text-[12.5px] font-medium text-ink">{note.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-dim">
                        {new Date(note.updatedAt).toLocaleDateString()}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selected && (
                <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-canvas">
                  <div className="flex items-center justify-between gap-2 border-b border-line bg-panel-2/50 px-3 py-2">
                    <span className="truncate font-mono text-[11px] text-dim">{selected.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selected.content).then(
                          () => toast.success("Note copied as Markdown."),
                          () => toast.error("Could not copy note."),
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                  </div>
                  <pre className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-3.5 font-mono text-[12px] leading-relaxed text-ink">
                    {selected.content}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
