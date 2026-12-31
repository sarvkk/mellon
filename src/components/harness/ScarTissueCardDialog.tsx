"use client";

import * as React from "react";
import { Download, Moon, Package, Sun } from "lucide-react";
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
import type { HarnessTurn } from "@/lib/acp/protocol";
import type { ConceptNode } from "@/lib/knowledge-graph";
import {
  buildScarTissueCardSvg,
  extractScarTissueFromTurns,
} from "@/lib/scar-tissue";
import {
  exportTrackAsStudyPack,
  serializeStudyPack,
} from "@/lib/study-packs";
import { slugifyFilename } from "@/lib/track-export";

type CardProps = {
  trackTitle: string;
  turns: readonly HarnessTurn[];
  trackConcepts: readonly ConceptNode[];
};

export function ScarTissueCardDialog({
  open,
  onOpenChange,
  ...props
}: CardProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex max-h-[90vh] max-w-[920px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[920px]"
      >
        <CardEditor key={props.trackTitle} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function CardEditor({ trackTitle, turns, trackConcepts }: CardProps) {
  const [cardTheme, setCardTheme] = React.useState<"dark" | "light">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
  );
  const base = React.useMemo(
    () => extractScarTissueFromTurns(trackTitle, turns, trackConcepts.map((c) => c.label)),
    [trackTitle, turns, trackConcepts],
  );
  const [customTitle, setCustomTitle] = React.useState<string | null>(null);
  const [customSubtitle, setCustomSubtitle] = React.useState("");

  const cardData = React.useMemo(() => ({
    ...base,
    title: customTitle?.trim() || base.title,
    subtitle: customSubtitle.trim() || base.subtitle,
  }), [base, customTitle, customSubtitle]);

  const svgMarkup = React.useMemo(
    () => buildScarTissueCardSvg(cardData, cardTheme),
    [cardData, cardTheme],
  );

  const svgDataUri = React.useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  );

  const downloadBlob = async (blob: Blob, filename: string, success: string) => {
    if (typeof window !== "undefined" && window.mellonDesktop?.saveFile) {
      try {
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        const res = await window.mellonDesktop.saveFile({
          filename,
          data: btoa(binary),
          encoding: "base64",
        });
        if (res.status === "saved") {
          toast.success(success);
        } else if (res.status === "error") {
          toast.error(res.error || "Could not save file.");
        }
        return;
      } catch {
        toast.error("Could not save file.");
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.info(`Started download: ${filename}`);
  };

  const downloadSvg = () => {
    void downloadBlob(
      new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" }),
      `${slugifyFilename(cardData.title)}-scar-tissue.svg`,
      "Saved Scar-Tissue SVG",
    );
  };

  const downloadPng = () => {
    const img = new Image();
    img.addEventListener("load", () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth * scale;
      canvas.height = img.naturalHeight * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return toast.error("Could not create PNG canvas");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return toast.error("Could not encode PNG");
        void downloadBlob(
          blob,
          `${slugifyFilename(cardData.title)}-scar-tissue.png`,
          "Saved Scar-Tissue PNG",
        );
      }, "image/png");
    });
    img.addEventListener("error", () => {
      toast.error("Could not render PNG — try downloading the SVG instead.");
    });
    img.src = svgDataUri;
  };

  const downloadAsPack = () => {
    const pack = exportTrackAsStudyPack(
      cardData.title,
      turns,
      trackConcepts.map((c) => ({ label: c.label, summary: c.summary })),
    );
    void downloadBlob(
      new Blob([serializeStudyPack(pack)], { type: "application/json;charset=utf-8" }),
      `${pack.id}.mellon-pack.json`,
      "Saved track as .mellon-pack.json",
    );
  };

  return (
    <>
      <DialogHeader className="shrink-0 border-b border-line px-5 py-3 pr-12">
        <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
          <span>Scar-Tissue Card</span>
        </DialogTitle>
        <DialogDescription className="sr-only">
          Export your Crucible attempts as an image or study pack.
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-5">
        <div className="grid items-end gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-dim">Card title</span>
            <Input
              value={customTitle ?? base.title}
              onChange={(e) => setCustomTitle(e.target.value)}
              aria-label="Card title"
              placeholder={base.title}
              className="h-8 border-line bg-canvas text-xs text-ink focus-visible:ring-2 focus-visible:ring-brand/25"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-dim">Takeaway (optional)</span>
            <Input
              value={customSubtitle}
              onChange={(e) => setCustomSubtitle(e.target.value)}
              aria-label="Optional subtitle or takeaway"
              placeholder={base.subtitle || "Key takeaway"}
              className="h-8 border-line bg-canvas text-xs text-ink focus-visible:ring-2 focus-visible:ring-brand/25"
            />
          </label>
          <div className="inline-flex h-8 items-center rounded-lg border border-line bg-canvas p-0.5 text-[11.5px]">
            <button
              type="button"
              aria-pressed={cardTheme === "dark"}
              onClick={() => setCardTheme("dark")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2.5 ${
                cardTheme === "dark" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink"
              }`}
            >
              <Moon className="h-3 w-3" aria-hidden />
              Dark
            </button>
            <button
              type="button"
              aria-pressed={cardTheme === "light"}
              onClick={() => setCardTheme("light")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2.5 ${
                cardTheme === "light" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink"
              }`}
            >
              <Sun className="h-3 w-3" aria-hidden />
              Light
            </button>
          </div>
        </div>
        <div className="overflow-hidden rounded-lg ring-1 ring-line">
          <img
            src={svgDataUri}
            alt={cardData.title}
            className="block w-full object-contain"
          />
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-5 py-3">
        <Button type="button" size="xs" variant="ghost" onClick={downloadAsPack} className="text-dim hover:text-ink">
          <Package className="h-3.5 w-3.5" aria-hidden />
          Export .mellon-pack.json
        </Button>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={downloadSvg}>
            <Download className="h-3.5 w-3.5" aria-hidden />
            Download SVG
          </Button>
          <Button type="button" size="sm" variant="accent" onClick={downloadPng}>
            <Download className="h-3.5 w-3.5" aria-hidden />
            Download PNG
          </Button>
        </div>
      </div>
    </>
  );
}
