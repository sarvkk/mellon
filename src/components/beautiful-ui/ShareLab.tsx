"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { labShare } from "@/lib/scar-tissue";

async function renderCard(uri: string) {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (blob) return new File([blob], "mellon.png", {type: "image/png"});
}

export function ShareLab({failures, checks}: {failures: number; checks: number}) {
  const { text, svg } = labShare(failures, checks);
  const uri = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  async function share() {
    try {
      if (navigator.share) {
        const file = await renderCard(uri).catch(() => undefined);
        const data = file && navigator.canShare?.({files: [file], text}) ? {text, files: [file]} : {text};
        await navigator.share(data);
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
          src={uri}
          className="mt-2 w-full"
        />
      </details>
      <p className="text-xs text-dim">{text}</p>
      <p className="text-xs text-dim">Card includes {failures} failed attempts and {checks} passing checks. No code or lab text.</p>
      <a download="mellon.svg" href={uri} className="mr-3 text-xs underline">Save card</a>
      <Button variant="outline" size="sm" onClick={share}>
        Share card
      </Button>
    </div>
  );
}
