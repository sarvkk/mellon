"use client";

import * as React from "react";
import { z } from "zod";
import { toast } from "sonner";
import type { ReaderDocument } from "@/lib/mnemonic-reader";
import type { CrucibleLabSpec } from "@/lib/interactive-labs";
import type { MellonStudyPack } from "@/lib/study-packs";
import type { TrackContext } from "@/lib/track-context";

const reader = z.object({
  id: z.string(), title: z.string(), sourceLabel: z.string(),
  kind: z.enum(["file", "url", "paste"]), language: z.string().optional(),
  sections: z.array(z.object({
    id: z.string(), anchor: z.string(), heading: z.string(), content: z.string(), isCode: z.boolean(),
    lineStart: z.number().optional(), lineEnd: z.number().optional(),
  })),
});
const bookmark = z.object({
  trackId: z.string(), at: z.number(),
  task: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("reader"), doc: reader, sectionId: z.string() }),
    z.object({ kind: z.literal("lab"), packId: z.string(), title: z.string() }),
  ]),
});
type Bookmark = z.infer<typeof bookmark>;

export function useContinuation(scope: string, activeId: string, tracks: TrackContext[],
  select: (track: TrackContext) => void, openReader: () => void) {
  const key = "mellon-return:v1:" + scope;
  const [saved, setSaved] = React.useState<{key: string; item?: Bookmark; dismissed?: string}>();
  const [lastReading, setLastReading] = React.useState<Bookmark>();
  const [readerStart, setReaderStart] = React.useState<{doc: ReaderDocument; sectionId: string}>();
  const [activeLiveLab, setActiveLiveLab] = React.useState<(CrucibleLabSpec & { packId: string }) | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    try {
      const parsed = bookmark.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
      setSaved({ key, item: parsed.data, dismissed: localStorage.getItem(key + ":hidden") ?? undefined });
    } catch { setSaved({key}); }
    try { setLastReading(bookmark.safeParse(JSON.parse(localStorage.getItem(key + ":reader") ?? "null")).data); }
    catch { setLastReading(undefined); }
    setReaderStart(undefined);
    setError("");
  }, [key]);

  function remember(task: Bookmark["task"], trackId = activeId) {
    const item = { trackId, at: Date.now(), task };
    setSaved({ key, item });
    if (task.kind === "reader") setLastReading(item);
    try {
      if (task.kind === "reader") {
        localStorage.setItem(key + ":reader", JSON.stringify(item));
        localStorage.removeItem(key);
      } else localStorage.setItem(key, JSON.stringify(item));
    }
    catch { toast.error("Could not save the return point on this device."); }
  }
  function openLab(pack: MellonStudyPack, trackId = activeId) {
    if (!pack.referee) return;
    const { language, starterCode, harnessCode, hints, noHints, hintsUnlockAfter } = pack.referee;
    setActiveLiveLab({ packId: pack.id, title: pack.title, language, starterCode, harnessCode,
      invariants: pack.survivalSpec?.invariants, hints, noHints, hintsUnlockAfter });
    remember({ kind: "lab", packId: pack.id, title: pack.title }, trackId);
  }
  const latest = activeId
    ? tracks.find(t => t.trackId === activeId && (t.hasDraft || t.turnId))
    : tracks.find(t => t.hasDraft) ?? tracks.find(t => t.turnId);
  const item = saved?.item ?? lastReading;
  const linked = tracks.find(t => t.trackId === item?.trackId);
  const task = item && (!activeId || item.trackId === activeId) && (!item.trackId || linked) && item.at >= (latest?.at ?? 0) ? item.task : undefined;
  const track = task ? linked : latest;
  const id = task ? String(item?.at) : JSON.stringify([track?.trackId, track?.turnId, track?.action]);
  const [resumed, setResumed] = React.useState("");
  const visible = saved?.key === key && !(activeId && resumed === id) && saved.dismissed !== id && (task || track);
  const continuation = visible ? {
    action: task?.kind === "lab" ? "Resume lab" : task ? "Continue reading" : activeId ? track?.action : "Continue studying",
    title: task?.kind === "lab" ? task.title : task ? task.doc.title : track?.title,
    question: !task && activeId ? track?.question : undefined,
    detail: task?.kind === "reader" ? task.doc.sections.find(s => s.id === task.sectionId)?.heading
      : task ? "Open the saved lab draft" : activeId ? track?.attempt : undefined,
    error,
    dismiss() {
      setSaved({key, item, dismissed: id});
      try { localStorage.setItem(key + ":hidden", id); } catch { /* Session only. */ }
    },
    async resume() {
      setError("");
      if (task?.kind === "lab") {
        try {
          const response = await fetch("/api/packs");
          const {packs} = await response.json() as {packs: MellonStudyPack[]};
          const pack = packs.find(p => p.id === task.packId);
          if (!pack?.referee) throw new Error();
          if (track) select(track);
          openLab(pack, item?.trackId);
        } catch { setError("Could not reopen this lab. Check that its study pack is installed."); }
        return;
      }
      setResumed(id);
      if (track) select(track);
      if (task?.kind === "reader") {
        setReaderStart(task);
        openReader();
      }
    },
  } : null;
  return { continuation, lastReading: lastReading?.task.kind === "reader" ? lastReading.task : undefined, hasMaterial: Boolean(task), readerStart, setReaderStart, activeLiveLab, setActiveLiveLab, openLab,
    rememberReader: (doc: ReaderDocument, sectionId: string) => remember({ kind: "reader", doc, sectionId }) };
}
