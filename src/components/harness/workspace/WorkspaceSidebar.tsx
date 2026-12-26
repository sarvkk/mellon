"use client";

import * as React from "react";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { SidebarNav } from "@/components/beautiful-ui/SidebarNav";

export const WorkspaceSidebar = React.memo(function WorkspaceSidebar({
  ctx,
  narrow,
}: {
  narrow: boolean;
  ctx: React.ComponentProps<typeof SidebarNav>;
}) {
  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    const isOpen = narrow && !ctx.collapsed;
    if (wasOpenRef.current && !isOpen && narrow) {
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('button[aria-label="Show sidebar"]')?.focus();
      });
    }
    wasOpenRef.current = isOpen;
  }, [narrow, ctx.collapsed]);

  if (!narrow) return <SidebarNav {...ctx} />;
  return (
    <Drawer
      swipeDirection="left"
      open={!ctx.collapsed}
      onOpenChange={(open) => ctx.onCollapsedChange?.(!open)}
    >
      <DrawerContent className="overflow-hidden [&_aside]:w-full! [&_[role=separator]]:hidden">
        <DrawerTitle className="sr-only">Workspace navigation</DrawerTitle>
        <SidebarNav {...ctx} collapsed={false} />
      </DrawerContent>
    </Drawer>
  );
});
