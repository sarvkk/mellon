"use client";

import * as React from "react";
import { toast } from "sonner";
import type { ReaderDocument } from "@/lib/mnemonic-reader";
import type { CrucibleLabSpec } from "@/lib/interactive-labs";
import type { MellonStudyPack } from "@/lib/study-packs";
import type { TrackContext } from "@/lib/track-context";

type Bookmark = {
  trackId: string;
  at: number;
  task:
    | { kind: "reader"; doc: ReaderDocument; sectionId: string }
    | { kind: "lab"; packId: string; title: string };
};

const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isOptNum = (v: unknown): v is number | undefined =>
  v === undefined || (typeof v === "number" && Number.isFinite(v));

function parseReaderDoc(v: unknown): ReaderDocument | undefined {
  if (!isRec(v) || typeof v.id !== "string" || typeof v.title !== "string" || typeof v.sourceLabel !== "string") return undefined;
  if (v.kind !== "file" && v.kind !== "url" && v.kind !== "paste") return undefined;
  if (v.language !== undefined && typeof v.language !== "string") return undefined;
  if (!Array.isArray(v.sections)) return undefined;
  const sections: ReaderDocument["sections"] = [];
  for (const s of v.sections) {
    if (!isRec(s) || typeof s.id !== "string" || typeof s.anchor !== "string" || typeof s.heading !== "string" ||
        typeof s.content !== "string" || typeof s.isCode !== "boolean" || !isOptNum(s.lineStart) || !isOptNum(s.lineEnd)) return undefined;
    sections.push({ id: s.id, anchor: s.anchor, heading: s.heading, content: s.content, isCode: s.isCode,
      ...(s.lineStart !== undefined ? { lineStart: s.lineStart } : {}), ...(s.lineEnd !== undefined ? { lineEnd: s.lineEnd } : {}) });
  }
  let metadata: ReaderDocument["metadata"];
  if (isRec(v.metadata)) {
    const authors = Array.isArray(v.metadata.authors)
      ? v.metadata.authors.filter((a): a is string => typeof a === "string")
      : undefined;
    const notes = Array.isArray(v.metadata.notes)
      ? v.metadata.notes.filter((n): n is string => typeof n === "string")
      : undefined;
    const sourceUrl = typeof v.metadata.sourceUrl === "string" ? v.metadata.sourceUrl : undefined;
    if ((authors && authors.length) || (notes && notes.length) || sourceUrl) {
      metadata = {
        ...(authors && authors.length ? { authors } : {}),
        ...(notes && notes.length ? { notes } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
      };
    }
  }
  return { id: v.id, title: v.title, sourceLabel: v.sourceLabel, kind: v.kind,
    ...(v.language !== undefined ? { language: v.language } : {}),
    ...(metadata ? { metadata } : {}),
    sections };
}

function parseBookmark(v: unknown): Bookmark | undefined {
  if (!isRec(v) || typeof v.trackId !== "string" || typeof v.at !== "number" || !Number.isFinite(v.at) || !isRec(v.task)) return undefined;
  if (v.task.kind === "reader" && typeof v.task.sectionId === "string") {
    const doc = parseReaderDoc(v.task.doc);
    return doc ? { trackId: v.trackId, at: v.at, task: { kind: "reader", doc, sectionId: v.task.sectionId } } : undefined;
  }
  if (v.task.kind === "lab" && typeof v.task.packId === "string" && typeof v.task.title === "string") {
    return { trackId: v.trackId, at: v.at, task: { kind: "lab", packId: v.task.packId, title: v.task.title } };
  }
  return undefined;
}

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
      const item = parseBookmark(JSON.parse(localStorage.getItem(key) ?? "null"));
      setSaved({ key, item, dismissed: localStorage.getItem(key + ":hidden") ?? undefined });
    } catch { setSaved({key}); }
    try { setLastReading(parseBookmark(JSON.parse(localStorage.getItem(key + ":reader") ?? "null"))); }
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
