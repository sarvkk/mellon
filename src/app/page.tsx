"use client";

import * as React from "react";
import {ErrorBoundary} from "@/components/harness/ErrorBoundary";
import {WorkspaceFeed} from "@/components/harness/workspace/WorkspaceFeed";
import {WorkspaceHeader} from "@/components/harness/workspace/WorkspaceHeader";
import {WorkspaceModals} from "@/components/harness/workspace/WorkspaceModals";
import {WorkspaceSidebar} from "@/components/harness/workspace/WorkspaceSidebar";
import {useMellonWorkspace} from "@/components/harness/workspace/useMellonWorkspace";

export default function MellonPage() {
  const ws = useMellonWorkspace();

  return (
    <ErrorBoundary>
      <div className="flex h-dvh overflow-hidden bg-canvas text-ink">
        <WorkspaceSidebar ctx={ws.sidebarProps} narrow={ws.narrow} />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          <WorkspaceHeader ctx={ws.shellContext} />
          <WorkspaceFeed
            ctx={ws.shellContext}
            feedScrollRef={ws.feedScrollRef}
            isNearBottom={ws.isNearBottom}
            scrollToBottom={ws.scrollToBottom}
            scrollToTurn={ws.scrollToTurn}
            handleFeedScroll={ws.handleFeedScroll}
            promptBar={ws.promptBarProps}
          />
        </main>

        <WorkspaceModals ctx={ws.modalContext} />
      </div>
    </ErrorBoundary>
  );
}
