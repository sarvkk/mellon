"use client";

import * as React from "react";
import dynamic from "next/dynamic";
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

const MarkdownBody = dynamic(
  () => import("@/components/beautiful-ui/MarkdownRenderer"),
  { ssr: false },
);

interface StudyNoteItem {
  name: string;
  title: string;
  updatedAt: string;
  content: string;
}

const WIDTH_STORAGE_KEY = "mellon-notes-width:v1";
const DEFAULT_WIDTH = 760;
const MIN_WIDTH = 420;
const MIN_VIEWPORT_MARGIN = 48;

function maxNotesWidth(): number {
  if (typeof window === "undefined") return DEFAULT_WIDTH;
  return Math.max(MIN_WIDTH, window.innerWidth - MIN_VIEWPORT_MARGIN);
}

function clampNotesWidth(width: number): number {
  return Math.max(MIN_WIDTH, Math.min(Math.round(width), maxNotesWidth()));
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trimStart();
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
  const [width, setWidth] = React.useState(DEFAULT_WIDTH);
  const widthRef = React.useRef(DEFAULT_WIDTH);
  const [resizing, setResizing] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(WIDTH_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_WIDTH) {
        const next = clampNotesWidth(saved);
        widthRef.current = next;
        setWidth(next);
      }
    } catch {
      // ignore
    }
    const onResize = () => {
      const next = clampNotesWidth(widthRef.current);
      if (next !== widthRef.current) {
        widthRef.current = next;
        setWidth(next);
      }
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const applyWidth = React.useCallback((next: number, persist = false) => {
    const clamped = clampNotesWidth(next);
    widthRef.current = clamped;
    setWidth(clamped);
    if (persist) {
      try {
        window.localStorage.setItem(WIDTH_STORAGE_KEY, String(clamped));
      } catch {
        // ignore
      }
    }
  }, []);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = widthRef.current;
    setResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (moveEvent: PointerEvent) => {
      // Dragging the left edge leftwards widens the drawer.
      applyWidth(startWidth + (startX - moveEvent.clientX));
    };
    const onUp = () => {
      setResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      try {
        window.localStorage.setItem(WIDTH_STORAGE_KEY, String(widthRef.current));
      } catch {
        // ignore
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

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
  const wide = width >= 640;
  const selectedBody = React.useMemo(
    () => (selected ? stripFrontmatter(selected.content) : ""),
    [selected],
  );

  return (
    <Drawer open={open} onOpenChange={onOpenChange} swipeDirection="right">
      <DrawerContent
        className="border-line bg-panel text-ink max-w-none sm:max-w-none"
        style={{ "--drawer-content-width": `${width}px` } as React.CSSProperties}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize study notes"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={maxNotesWidth()}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={startResize}
          onDoubleClick={() => applyWidth(DEFAULT_WIDTH, true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              applyWidth(widthRef.current + 24, true);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              applyWidth(widthRef.current - 24, true);
            } else if (e.key === "Home") {
              e.preventDefault();
              applyWidth(DEFAULT_WIDTH, true);
            }
          }}
          className={`group absolute inset-y-0 left-0 z-20 hidden w-2 cursor-col-resize touch-none sm:block ${
            resizing ? "bg-brand/40" : "hover:bg-brand/30"
          } transition-colors`}
        >
          <span className="pointer-events-none absolute top-1/2 left-1/2 h-8 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-dim/50 transition-colors group-hover:bg-brand" />
        </div>

        <DrawerHeader className="shrink-0 border-b border-line px-4 pt-3 pb-3 sm:pl-5">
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

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 pt-3">
          <div className="relative shrink-0">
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
                Ask Mellon to save a summary or flashcard set as a study note.
              </p>
            </div>
          ) : (
            <div
              className={
                wide
                  ? "grid min-h-0 flex-1 grid-cols-[220px_minmax(0,1fr)] gap-3"
                  : "flex min-h-0 flex-1 flex-col gap-3"
              }
            >
              <div
                className={
                  wide
                    ? "space-y-1 overflow-y-auto pr-1"
                    : "flex shrink-0 gap-1.5 overflow-x-auto pb-1"
                }
              >
                {filtered.map((note) => {
                  const active = selected?.name === note.name;
                  return (
                    <button
                      key={note.name}
                      type="button"
                      onClick={() => setSelectedName(note.name)}
                      className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                        wide ? "w-full" : "w-[200px] shrink-0"
                      } ${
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
                <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-canvas">
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-panel-2/50 px-3 py-2">
                    <span className="truncate font-mono text-[11px] text-dim">{selected.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selected.content).then(
                          () => toast.success("Note copied as Markdown."),
                          () => toast.error("Could not copy note."),
                        );
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    <MarkdownBody markdown={selectedBody} isStreaming={false} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
