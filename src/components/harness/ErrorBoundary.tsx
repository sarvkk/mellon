"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error: Error) {
    console.error("[Mellon] Workspace error:", error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-canvas px-6 text-center text-ink">
        <div className="max-w-md rounded-xl border border-line bg-panel p-6 shadow-lg">
          <h1 className="text-[15px] font-semibold text-ink">Mellon hit a rendering error</h1>
          <p className="mt-2 font-mono text-[12px] text-dim">{this.state.message}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="accent"
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try again
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => window.location.reload()}
            >
              Reload app
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
