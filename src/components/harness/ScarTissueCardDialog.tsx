"use client";

import * as React from "react";
import { Download, Flame, Moon, Package, Sun } from "lucide-react";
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

export function ScarTissueCardDialog({
  open,
  onOpenChange,
  trackTitle,
  turns,
  trackConcepts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trackTitle: string;
  turns: readonly HarnessTurn[];
  trackConcepts: readonly ConceptNode[];
}) {
  const [cardTheme, setCardTheme] = React.useState<"dark" | "light">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
  );
  const [customTitle, setCustomTitle] = React.useState(trackTitle);
  const [customSubtitle, setCustomSubtitle] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setCustomTitle(trackTitle);
      setCustomSubtitle("");
      setCardTheme(
        document.documentElement.classList.contains("dark") ? "dark" : "light",
      );
    }
  }, [open, trackTitle]);

  const cardData = React.useMemo(() => {
    const base = extractScarTissueFromTurns(
      customTitle || trackTitle,
      turns,
      trackConcepts.map((c) => c.label),
    );
    return {
      ...base,
      subtitle: customSubtitle.trim() || base.subtitle,
    };
  }, [customTitle, customSubtitle, trackTitle, turns, trackConcepts]);

  const svgMarkup = React.useMemo(
    () => buildScarTissueCardSvg(cardData, cardTheme),
    [cardData, cardTheme],
  );

  const svgDataUri = React.useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  );

  const downloadSvg = () => {
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugifyFilename(cardData.title)}-scar-tissue.svg`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded Scar-Tissue SVG");
  };

  const downloadPng = () => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 1200;
      const height = img.naturalHeight || 675;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${slugifyFilename(cardData.title)}-scar-tissue.png`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success("Downloaded Scar-Tissue PNG");
      }, "image/png");
    };
    img.onerror = () => {
      toast.error("Could not render PNG — try downloading the SVG instead.");
    };
    img.src = svgDataUri;
  };

  const downloadAsPack = () => {
    const pack = exportTrackAsStudyPack(
      cardData.title,
      turns,
      trackConcepts.map((c) => ({ label: c.label, summary: c.summary })),
    );
    const blob = new Blob([serializeStudyPack(pack)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.id}.mellon-pack.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported track as .mellon-pack.json");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton
        className="flex max-h-[90vh] max-w-[920px] flex-col gap-0 overflow-hidden rounded-xl border border-line bg-panel p-0 text-ink sm:max-w-[920px]"
      >
        <DialogHeader className="shrink-0 border-b border-line px-5 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
            <Flame className="h-4 w-4 text-brand" />
            <span>Crucible Scar-Tissue Card &amp; Pack Export</span>
          </DialogTitle>
          <DialogDescription className="text-[11.5px] text-dim">
            Share the kill-trace lineage (<code className="font-mono text-ink">v0 → vK</code>) that forged your mental model, or export this session as a portable <code className="font-mono text-ink">.mellon-pack.json</code>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto p-5">
          <div className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
            <Input
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              aria-label="Card title"
              placeholder="Card title"
              className="h-8 border-line bg-canvas text-xs text-ink"
            />
            <Input
              value={customSubtitle}
              onChange={(e) => setCustomSubtitle(e.target.value)}
              aria-label="Optional subtitle or takeaway"
              placeholder="Optional subtitle / takeaway"
              className="h-8 border-line bg-canvas text-xs text-ink"
            />
            <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11.5px]">
              <button
                type="button"
                aria-pressed={cardTheme === "dark"}
                onClick={() => setCardTheme("dark")}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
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
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                  cardTheme === "light" ? "bg-panel-2 font-medium text-ink" : "text-dim hover:text-ink"
                }`}
              >
                <Sun className="h-3 w-3" aria-hidden />
                Ocean
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-line bg-canvas shadow-sm">
            <img
              src={svgDataUri}
              alt={cardData.title}
              className="block w-full object-contain"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="button" size="sm" variant="outline" onClick={downloadAsPack}>
              <Package className="h-3.5 w-3.5" />
              Export as .mellon-pack.json
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={downloadSvg}>
                <Download className="h-3.5 w-3.5" />
                Download SVG
              </Button>
              <Button type="button" size="sm" variant="accent" onClick={downloadPng}>
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
