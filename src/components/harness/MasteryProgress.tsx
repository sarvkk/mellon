"use client";

import { motion, useReducedMotion } from "motion/react";
import type { promotions } from "@/lib/learning-insights";

const stages = ["introduced", "practiced", "mastered"];

export function MasteryProgress({ changes }: { changes: ReturnType<typeof promotions> }) {
  const reduced = useReducedMotion();
  return <div className="space-y-3">
    {changes.map(({id, label, from, to, review}) => (
      <div key={id} className="space-y-1.5">
        <p className="font-medium [overflow-wrap:anywhere]">{label}</p>
        <p className="sr-only">{from} → {to}</p>
        <ol aria-hidden className="flex gap-2 text-xs">
          {stages.map((stage, i) => (
            <li key={stage} className={stage === to ? "font-semibold text-brand" : "text-dim"}>
              <div className="mb-1 h-1 overflow-hidden rounded-full bg-panel-2">
                <motion.div className="h-full origin-left bg-brand"
                  initial={{scaleX: reduced || i <= stages.indexOf(from) ? 1 : 0}}
                  animate={{scaleX: i <= stages.indexOf(to) ? 1 : 0}}
                  transition={{duration: reduced ? 0 : 0.18, ease: "easeOut"}} />
              </div>
              {stage}
            </li>
          ))}
        </ol>
        {review && <p className="text-xs text-dim">Review {review}</p>}
      </div>
    ))}
  </div>;
}
