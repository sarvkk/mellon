"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { labShare } from "@/lib/scar-tissue";

export function ShareLab() {
  const { text, svg } = labShare();
  async function share() {
    try {
      if (navigator.share) {
        const files = [
          new File([svg], "mellon.svg", { type: "image/svg+xml" }),
        ];
        await navigator.share(
          navigator.canShare?.({ files }) ? { text, files } : { text },
        );
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success("Copied card text");
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        toast.error("Could not share. Copy the preview text instead.");
    }
  }
  return (
    <div className="space-y-2">
      <details>
        <summary className="cursor-pointer text-xs">
          Preview Scar-Tissue card
        </summary>
        <img
          alt={text}
          src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)}
          className="mt-2 w-full"
        />
      </details>
      <p className="text-xs text-dim">{text}</p>
      <Button variant="outline" size="sm" onClick={share}>
        Share card
      </Button>
    </div>
  );
}
