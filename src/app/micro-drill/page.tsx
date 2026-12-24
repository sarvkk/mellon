"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { MicroDrillSurface } from "@/components/harness/MicroDrillSurface";

function MicroDrillInner() {
  const params = useSearchParams();
  const tab = params.get("tab") === "capture" ? "capture" : "drill";
  const clip = params.get("clip") ?? "";
  return (
    <main data-micro-drill-window className="app-shell w-screen overflow-hidden bg-panel">
      <MicroDrillSurface initialTab={tab} initialClip={clip} compact />
    </main>
  );
}

export default function MicroDrillPage() {
  return (
    <React.Suspense
      fallback={
        <main className="app-shell flex w-screen items-center justify-center bg-panel text-xs text-dim">
          Loading micro-drill…
        </main>
      }
    >
      <MicroDrillInner />
    </React.Suspense>
  );
}
