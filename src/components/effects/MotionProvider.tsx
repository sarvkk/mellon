"use client";

import * as React from "react";
import { MotionConfig } from "motion/react";

/** Honors prefers-reduced-motion for every motion/react animation in the app. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
