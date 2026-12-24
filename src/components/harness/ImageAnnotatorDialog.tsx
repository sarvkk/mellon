"use client";

import * as React from "react";
import {
  ArrowUpRight,
  Check,
  Circle,
  Download,
  Minus,
  Paperclip,
  Pen,
  Redo2,
  Send,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { getLocalMediaBasename } from "@/lib/local-media";
import { deliverAnnotatedImage } from "@/lib/image-annotator-bus";
import type { AcpAttachment } from "@/lib/acp/protocol";
import { cn } from "@/lib/utils";

export type AnnotationTool = "pen" | "arrow" | "line" | "rect" | "ellipse" | "text";

export interface NormalizedPoint {
  x: number;
  y: number;
}

export type AnnotationShape =
  | {
      type: "pen";
      color: string;
      width: number;
      points: NormalizedPoint[];
    }
  | {
      type: "arrow" | "line" | "rect" | "ellipse";
      color: string;
      width: number;
      start: NormalizedPoint;
      end: NormalizedPoint;
    }
  | {
      type: "text";
      color: string;
      width: number;
      at: NormalizedPoint;
      text: string;
    };

const COLORS = [
  { id: "red", value: "#ef4444", label: "Red" },
  { id: "amber", value: "#f59e0b", label: "Amber" },
  { id: "blue", value: "#3b82f6", label: "Blue" },
  { id: "emerald", value: "#10b981", label: "Green" },
  { id: "white", value: "#ffffff", label: "White" },
  { id: "ink", value: "#111827", label: "Black" },
] as const;

const WIDTHS = [
  { value: 2.5, label: "Thin" },
  { value: 4.5, label: "Medium" },
  { value: 8, label: "Bold" },
] as const;

const TOOLS: { id: AnnotationTool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "arrow", label: "Arrow", icon: ArrowUpRight },
  { id: "pen", label: "Draw", icon: Pen },
  { id: "line", label: "Line", icon: Minus },
  { id: "rect", label: "Box", icon: Square },
  { id: "ellipse", label: "Circle", icon: Circle },
  { id: "text", label: "Text", icon: Type },
];

const MAX_EXPORT_DIM = 2048;

export function drawAnnotationShape(
  ctx: CanvasRenderingContext2D,
  shape: AnnotationShape,
  widthPx: number,
  heightPx: number,
) {
  const scale = Math.max(widthPx, heightPx) / 900;
  const stroke = Math.max(1.5, shape.width * scale);

  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = stroke;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (shape.type === "pen") {
    if (shape.points.length === 0) {
      ctx.restore();
      return;
    }
    ctx.beginPath();
    const first = shape.points[0];
    ctx.moveTo(first.x * widthPx, first.y * heightPx);
    if (shape.points.length === 1) {
      ctx.arc(first.x * widthPx, first.y * heightPx, stroke / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 1; i < shape.points.length; i += 1) {
        const pt = shape.points[i];
        ctx.lineTo(pt.x * widthPx, pt.y * heightPx);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (shape.type === "text") {
    const fontSize = Math.max(14, Math.round((14 + shape.width * 2.5) * scale));
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = "top";
    const x = shape.at.x * widthPx;
    const y = shape.at.y * heightPx;
    // Subtle dark/light halo so labels remain legible on any diagram background.
    ctx.lineWidth = Math.max(3, fontSize * 0.18);
    ctx.strokeStyle = shape.color === "#111827" ? "rgba(255,255,255,0.9)" : "rgba(17,24,39,0.85)";
    ctx.strokeText(shape.text, x, y);
    ctx.fillStyle = shape.color;
    ctx.fillText(shape.text, x, y);
    ctx.restore();
    return;
  }

  const x1 = shape.start.x * widthPx;
  const y1 = shape.start.y * heightPx;
  const x2 = shape.end.x * widthPx;
  const y2 = shape.end.y * heightPx;

  if (shape.type === "line") {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (shape.type === "arrow") {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      const headLen = Math.min(Math.max(12 * scale, stroke * 3.8), dist * 0.45);
      const angle = Math.atan2(dy, dx);
      // Shorten the shaft slightly so it doesn't poke past the triangular tip.
      const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
      const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fill();
    }
  } else if (shape.type === "rect") {
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  } else if (shape.type === "ellipse") {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    if (rx > 0.5 || ry > 0.5) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function buildDownloadFilename(
  src: string,
  hasAnnotations: boolean,
  preferredName?: string,
): string {
  if (preferredName?.trim()) {
    const base = preferredName.trim().replace(/^.*[\\/]/, "") || "image.png";
    const safeBase = base.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80) || "image.png";
    const stem = safeBase.replace(/\.[^.]+$/, "") || "image";
    return `${stem}.png`;
  }
  const base = getLocalMediaBasename(src) || "image.png";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const safeStem = stem.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 64) || "image";
  return hasAnnotations ? `annotated-${safeStem}.png` : `${safeStem}.png`;
}

export interface ImageAnnotatorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string;
  alt?: string;
  filename?: string;
  replaceAttachmentIndex?: number;
}

export function ImageAnnotatorDialog({
  open,
  onOpenChange,
  src,
  alt,
  filename,
  replaceAttachmentIndex,
}: ImageAnnotatorDialogProps) {
  const replacing = replaceAttachmentIndex !== undefined;
  const [tool, setTool] = React.useState<AnnotationTool>("arrow");
  const [color, setColor] = React.useState<string>(COLORS[0].value);
  const [strokeWidth, setStrokeWidth] = React.useState<number>(WIDTHS[1].value);
  const [shapes, setShapes] = React.useState<AnnotationShape[]>([]);
  const [redoStack, setRedoStack] = React.useState<AnnotationShape[]>([]);
  const [note, setNote] = React.useState("");
  const [imgLoaded, setImgLoaded] = React.useState(false);
  const [imgError, setImgError] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [textDraft, setTextDraft] = React.useState<{
    at: NormalizedPoint;
    value: string;
  } | null>(null);

  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const draftShapeRef = React.useRef<AnnotationShape | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const textInputRef = React.useRef<HTMLInputElement | null>(null);

  const title = (alt && alt.trim()) || getLocalMediaBasename(src) || "Image";
  const hasEdits = shapes.length > 0 || Boolean(textDraft?.value.trim());
  const deliverRef = React.useRef<(mode: "attach" | "send") => Promise<void>>(async () => {});

  const redrawOverlay = React.useCallback(
    (committed: AnnotationShape[], activeDraft: AnnotationShape | null) => {
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img) return;
      const rect = img.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      for (const shape of committed) {
        drawAnnotationShape(ctx, shape, rect.width, rect.height);
      }
      if (activeDraft) {
        drawAnnotationShape(ctx, activeDraft, rect.width, rect.height);
      }
    },
    [],
  );

  const scheduleRedraw = React.useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      redrawOverlay(shapes, draftShapeRef.current);
    });
  }, [redrawOverlay, shapes]);

  React.useEffect(() => {
    if (!imgLoaded) return;
    redrawOverlay(shapes, draftShapeRef.current);
  }, [imgLoaded, redrawOverlay, shapes]);

  React.useEffect(() => {
    const img = imgRef.current;
    if (!img || !imgLoaded) return;
    const observer = new ResizeObserver(() => {
      redrawOverlay(shapes, draftShapeRef.current);
    });
    observer.observe(img);
    return () => observer.disconnect();
  }, [imgLoaded, redrawOverlay, shapes]);

  React.useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (textDraft) {
      window.requestAnimationFrame(() => textInputRef.current?.focus());
    }
  }, [textDraft]);

  const handleUndo = React.useCallback(() => {
    setShapes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = React.useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setShapes((s) => [...s, last]);
      return prev.slice(0, -1);
    });
  }, []);

  // Keyboard shortcuts for undo/redo/save inside the modal
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (imgLoaded && !busy) {
          void deliverRef.current("attach");
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.key.toLowerCase() === "z" && e.shiftKey) || e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, imgLoaded, busy, handleUndo, handleRedo]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): NormalizedPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const commitTextDraft = React.useCallback(() => {
    if (!textDraft) return;
    const trimmed = textDraft.value.trim();
    if (trimmed) {
      setShapes((prev) => [
        ...prev,
        {
          type: "text",
          color,
          width: strokeWidth,
          at: textDraft.at,
          text: trimmed,
        },
      ]);
      setRedoStack([]);
    }
    setTextDraft(null);
  }, [color, strokeWidth, textDraft]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !imgLoaded) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (tool === "text") {
      if (textDraft) commitTextDraft();
      setTextDraft({ at: pt, value: "" });
      return;
    }

    if (textDraft) commitTextDraft();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "pen") {
      draftShapeRef.current = {
        type: "pen",
        color,
        width: strokeWidth,
        points: [pt],
      };
    } else {
      draftShapeRef.current = {
        type: tool,
        color,
        width: strokeWidth,
        start: pt,
        end: pt,
      };
    }
    scheduleRedraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const active = draftShapeRef.current;
    if (!active) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (active.type === "pen") {
      const prev = active.points[active.points.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.002) {
        active.points.push(pt);
      }
    } else if (active.type !== "text") {
      active.end = pt;
    }
    scheduleRedraw();
  };

  const finishStroke = () => {
    const active = draftShapeRef.current;
    if (!active) return;
    draftShapeRef.current = null;

    let keep = true;
    if (active.type === "pen") {
      keep = active.points.length >= 1;
    } else if (active.type !== "text") {
      keep = Math.hypot(active.end.x - active.start.x, active.end.y - active.start.y) > 0.004;
    }

    if (keep) {
      setShapes((prev) => [...prev, active]);
      setRedoStack([]);
    } else {
      redrawOverlay(shapes, null);
    }
  };

  const renderCompositeBlob = async (): Promise<{ blob: Blob; filename: string } | null> => {
    const img = imgRef.current;
    if (!img || !imgLoaded || img.naturalWidth === 0 || img.naturalHeight === 0) {
      toast.error("Image is still loading.");
      return null;
    }

    // Commit any active text callout before exporting.
    const allShapes =
      textDraft && textDraft.value.trim()
        ? [
            ...shapes,
            {
              type: "text" as const,
              color,
              width: strokeWidth,
              at: textDraft.at,
              text: textDraft.value.trim(),
            },
          ]
        : shapes;

    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = longest > MAX_EXPORT_DIM ? MAX_EXPORT_DIM / longest : 1;
    const outW = Math.max(1, Math.round(img.naturalWidth * scale));
    const outH = Math.max(1, Math.round(img.naturalHeight * scale));

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext("2d");
    if (!ctx) {
      toast.error("Could not create export canvas.");
      return null;
    }

    try {
      ctx.drawImage(img, 0, 0, outW, outH);
      for (const shape of allShapes) {
        drawAnnotationShape(ctx, shape, outW, outH);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!blob) {
        toast.error("Could not encode annotated image.");
        return null;
      }
      return {
        blob,
        filename: buildDownloadFilename(src, allShapes.length > 0, filename),
      };
    } catch {
      toast.error("Cannot export this cross-origin image.");
      return null;
    }
  };

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await renderCompositeBlob();
      if (!result) return;
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Downloaded ${result.filename}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeliverToChat = async (mode: "attach" | "send") => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await renderCompositeBlob();
      if (!result) return;

      if (result.blob.size > 5 * 1024 * 1024) {
        toast.error("Exported image exceeds the 5 MB attachment limit.");
        return;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(String(reader.result)), { once: true });
        reader.addEventListener("error", () => reject(new Error("Could not read exported image")), {
          once: true,
        });
        reader.readAsDataURL(result.blob);
      });
      const comma = dataUrl.indexOf(",");
      const attachment: AcpAttachment = {
        name: result.filename,
        mimeType: "image/png",
        size: result.blob.size,
        data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      };

      const delivered = deliverAnnotatedImage({
        attachment,
        note: note.trim() || undefined,
        mode,
        replaceAttachmentIndex,
      });

      if (!delivered) {
        toast.error("No active chat input available to receive the image.");
        return;
      }

      if (mode === "attach") {
        toast.success(replacing ? "Updated image in composer." : "Attached annotated image to chat.");
      }
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  deliverRef.current = handleDeliverToChat;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 isolate z-50 bg-black/75 duration-150 supports-backdrop-filter:backdrop-blur-[2px] data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          aria-label={`Edit ${title}`}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden px-4 py-6 text-white outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Preview and annotate this image with arrows, shapes, or text, then update it in the
            composer, send it to chat, or download it.
          </DialogPrimitive.Description>

          {/* Click the backdrop to dismiss, matching the expanded image preview. */}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close image preview"
            onClick={() => onOpenChange(false)}
            className="absolute inset-0 z-0 cursor-zoom-out"
          />

          {/* Floating markup toolbar */}
          <div className="absolute left-1/2 top-4 z-20 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-xl border border-white/10 bg-zinc-950/80 p-1 shadow-2xl backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TOOLS.map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (textDraft) commitTextDraft();
                    setTool(item.id);
                  }}
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
                    active
                      ? "bg-white text-zinc-950 shadow-sm"
                      : "text-white/65 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}

            <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />

            <div className="flex shrink-0 items-center gap-1.5 px-1.5">
              {COLORS.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => setColor(swatch.value)}
                  title={swatch.label}
                  aria-label={swatch.label}
                  aria-pressed={color === swatch.value}
                  className={cn(
                    "h-4 w-4 shrink-0 rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
                    color === swatch.value
                      ? "scale-110 border-white/80 ring-2 ring-white/80 ring-offset-2 ring-offset-zinc-950"
                      : "border-white/25 hover:scale-110",
                  )}
                  style={{ backgroundColor: swatch.value }}
                />
              ))}
            </div>

            <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />

            {WIDTHS.map((w) => (
              <button
                key={w.label}
                type="button"
                onClick={() => setStrokeWidth(w.value)}
                title={`${w.label} stroke`}
                aria-label={`${w.label} stroke`}
                aria-pressed={strokeWidth === w.value}
                className={cn(
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
                  strokeWidth === w.value
                    ? "bg-white/15 text-white"
                    : "text-white/55 hover:bg-white/10 hover:text-white",
                )}
              >
                <span
                  className="block rounded-full bg-current"
                  style={{
                    width: `${Math.min(10, Math.round(w.value * 1.5))}px`,
                    height: `${Math.min(10, Math.round(w.value * 1.5))}px`,
                  }}
                />
              </button>
            ))}

            <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />

            <button
              type="button"
              onClick={handleUndo}
              disabled={shapes.length === 0}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-30"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-30"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShapes([]);
                setRedoStack([]);
                setTextDraft(null);
              }}
              disabled={shapes.length === 0 && !textDraft}
              title="Clear annotations"
              aria-label="Clear annotations"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-30"
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />

            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={!imgLoaded || busy}
              title="Download image"
              aria-label="Download image"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:pointer-events-none disabled:opacity-30"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleDeliverToChat("attach")}
              disabled={!imgLoaded || busy}
              title={
                replacing
                  ? hasEdits
                    ? "Save edits to composer (Ctrl+S)"
                    : "Update image in composer (Ctrl+S)"
                  : hasEdits
                    ? "Attach edited image to composer (Ctrl+S)"
                    : "Attach to composer (Ctrl+S)"
              }
              aria-label={
                replacing
                  ? hasEdits
                    ? "Save edits to composer"
                    : "Update image in composer"
                  : hasEdits
                    ? "Attach edited image to composer"
                    : "Attach to composer"
              }
              className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-30",
                hasEdits
                  ? "annotator-save-glow bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                  : "text-white/65 hover:bg-white/10 hover:text-white",
              )}
            >
              {replacing ? (
                <Check className={cn("h-4 w-4", hasEdits && "stroke-[2.5]")} />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Centered image stage */}
          <div className="relative z-10 flex min-h-0 w-full flex-1 items-center justify-center px-4 pb-24 pt-16">
            {imgError ? (
              <div className="text-center text-sm text-white/60">
                Could not load image for annotation.
              </div>
            ) : (
              <div className="flex max-h-full max-w-[92vw] flex-col items-center">
                <div className="relative inline-flex max-h-full items-center justify-center">
                  <img
                    ref={imgRef}
                    src={src}
                    alt={title}
                    draggable={false}
                    onLoad={() => {
                      setImgLoaded(true);
                      setImgError(false);
                    }}
                    onError={() => setImgError(true)}
                    className="block max-h-[calc(100dvh-11rem)] max-w-[92vw] select-none rounded-lg border border-white/15 bg-zinc-900 object-contain shadow-2xl"
                  />
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={finishStroke}
                    onPointerCancel={finishStroke}
                    className={cn(
                      "absolute inset-0 h-full w-full touch-none rounded-lg",
                      tool === "text" ? "cursor-text" : "cursor-crosshair",
                    )}
                  />
                  {textDraft && (
                    <input
                      ref={textInputRef}
                      type="text"
                      value={textDraft.value}
                      onChange={(e) =>
                        setTextDraft((prev) => (prev ? { ...prev, value: e.target.value } : null))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitTextDraft();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setTextDraft(null);
                        }
                      }}
                      onBlur={commitTextDraft}
                      placeholder="Type label…"
                      className="absolute z-10 min-w-[120px] rounded-md border border-white/25 bg-zinc-900/95 px-2 py-1 text-xs font-medium text-white shadow-xl outline-none placeholder:text-white/40 focus:border-white/50"
                      style={{
                        left: `${Math.min(82, Math.max(2, textDraft.at.x * 100))}%`,
                        top: `${Math.min(88, Math.max(2, textDraft.at.y * 100))}%`,
                      }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    title="Close"
                    aria-label="Close image preview"
                    className="absolute right-2 top-2 z-20 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/55 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/75 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 flex max-w-[92vw] flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center text-xs">
                  <span className="truncate text-white/55">{title}</span>
                  {hasEdits && (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300/90">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                      <span>
                        {replacing
                          ? "Click ✓ above to apply edits"
                          : "Click 📎 above to attach edits"}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Floating note + send */}
          <div className="absolute bottom-4 left-1/2 z-20 flex w-[min(calc(100vw-2rem),560px)] -translate-x-1/2 items-center gap-1 rounded-xl border border-white/10 bg-zinc-950/80 p-1.5 shadow-2xl backdrop-blur-md">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleDeliverToChat("send");
                }
              }}
              placeholder="Optional question about your annotations…"
              className="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-xs text-white outline-none placeholder:text-white/40"
            />

            <button
              type="button"
              onClick={() => void handleDeliverToChat("send")}
              disabled={!imgLoaded || busy}
              title="Send to chat"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-brand-contrast transition-colors hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Send to chat</span>
              <span className="sm:hidden">Send</span>
            </button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
