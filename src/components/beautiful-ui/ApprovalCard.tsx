"use client";

import * as React from "react";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface PermissionRequestItem {
  requestId: string;
  sessionId?: string;
  title: string;
  description?: string;
  toolKind?: string;
  options: Array<{ optionId: string; kind?: string; name: string }>;
}

export function PermissionApprovalCard({
  request,
  onResolve,
}: {
  request: PermissionRequestItem;
  onResolve: (requestId: string, optionId: string | null) => void;
}) {
  const [submitting, setSubmitting] = React.useState(false);

  const handlePick = (optionId: string | null) => {
    if (submitting) return;
    setSubmitting(true);
    onResolve(request.requestId, optionId);
  };

  return (
    <section
      aria-live="assertive"
      className="rounded-lg border border-brand/40 bg-panel p-3.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 text-brand" />
          <h3 className="text-[13px] font-medium text-ink">{request.title}</h3>
        </div>
        {request.toolKind && (
          <span className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[10.5px] text-dim">
            {request.toolKind}
          </span>
        )}
      </div>

      {request.description && (
        <p className="mt-2 break-all rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-dim">
          {request.description}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={submitting}
          onClick={() => handlePick(null)}
          className="h-7 rounded-md text-xs text-dim hover:text-ink"
        >
          Deny
        </Button>
        {request.options.map((opt) => {
          const isOnce = /allow_once|allowOnce/i.test(String(opt.kind || opt.name));
          return (
            <Button
              key={opt.optionId}
              size="sm"
              variant={isOnce ? "accent" : "outline"}
              disabled={submitting}
              onClick={() => handlePick(opt.optionId)}
              className="h-7 rounded-md text-xs"
            >
              {opt.name}
            </Button>
          );
        })}
      </div>
    </section>
  );
}
