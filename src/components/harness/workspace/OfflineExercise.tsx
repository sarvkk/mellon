"use client";

import { AnalyticsConsent } from "../AnalyticsConsent";
import { recordLearning } from "@/lib/learning-insights";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type Attempt =
  | { step: "predict" }
  | { step: "explain"; found: boolean }
  | { step: "apply"; found: boolean }
  | { step: "feedback"; found: boolean; keepLooking: boolean };

export function OfflineExercise({ onClose, firstRun }: { onClose: () => void; firstRun?:boolean }) {
  const [attempt, setAttempt] = React.useState<Attempt>({ step: "predict" });
  const [explanation, setExplanation] = React.useState("");
  const steps = ["Predict", "Explain", "Apply", "Reflect"];
  const current = {predict: 0, explain: 1, apply: 2, feedback: 3}[attempt.step];
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    if (attempt.step !== "predict") heading.current?.focus();
  }, [attempt.step]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <ol aria-label="Exercise progress" className="flex gap-2 pr-6 text-xs">
          {steps.map((label, index) => (
            <li key={label} aria-current={index === current ? "step" : undefined}
              className="flex-1 text-dim aria-[current=step]:font-semibold aria-[current=step]:text-ink">
              <div className="mb-1 h-1 overflow-hidden rounded-full bg-panel-2">
                <div className="h-full origin-left bg-brand transition-transform duration-200 ease-out motion-reduce:transition-none"
                  style={{transform: index <= current ? "scaleX(1)" : "scaleX(0)"}} />
              </div>
              {label}
            </li>
          ))}
        </ol>
        <DialogHeader className="pr-5">
          <DialogTitle ref={heading} tabIndex={-1} className="outline-none">
            {attempt.step === "predict" && "Will the lookup find B?"}
            {attempt.step === "explain" && "The search stops too soon"}
            {attempt.step === "apply" && "Try a different deletion"}
            {attempt.step === "feedback" && "What your answers show"}
          </DialogTitle>
          <DialogDescription>
            {attempt.step === "predict" && "In this hash table, A and B both start at slot 2. A got there first, so B went in slot 3. A lookup checks consecutive slots until it finds the key or an empty slot."}
            {attempt.step === "explain" && "B is still in slot 3. The lookup starts at slot 2, sees an empty slot and reports B missing before checking slot 3."}
            {attempt.step === "apply" && "Now A, B and C all start at slot 2 and occupy slots 2, 3 and 4. You delete B. What should a search for C do at slot 3?"}
            {attempt.step === "feedback" && (attempt.found
              ? "You expected B to be found. Its position stayed the same, but clearing A cut off the search."
              : "You predicted that clearing A would hide B even though B was still in the table.")}
          </DialogDescription>
        </DialogHeader>
        {attempt.step === "predict" && (
          <>
            <div className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line text-center text-sm">
              {["A", "B", "Empty"].map((key, i) => (
                <div key={key} className="py-3"><span className="block text-xs text-dim">Slot {i + 2}</span>{key}</div>
              ))}
            </div>
            <p className="text-sm">You delete A by making slot 2 empty. What happens when you look up B?</p>
            <Button className="h-auto min-h-8 whitespace-normal py-2" variant="outline" onClick={() => { recordLearning(["attempts"]); setAttempt({ step: "explain", found: true }); }}>It finds B in slot 3</Button>
            <Button className="h-auto min-h-8 whitespace-normal py-2" variant="outline" onClick={() => { recordLearning(["attempts"]); setAttempt({ step: "explain", found: false }); }}>It reports B missing</Button>
          </>
        )}
        {attempt.step === "explain" && (
          <>
            <label htmlFor="revision" className="text-sm font-medium">In your own words, why does clearing A hide B, and how could you fix it?</label>
            <Textarea id="revision" value={explanation} onChange={e => setExplanation(e.target.value)} />
            <Button variant="accent" disabled={!explanation.trim()} onClick={() => setAttempt({ step: "apply", found: attempt.found })}>Try another case</Button>
          </>
        )}
        {attempt.step === "apply" && (
          <>
            <Button className="h-auto min-h-8 whitespace-normal py-2" variant="outline" onClick={() => setAttempt({ ...attempt, step: "feedback", keepLooking: false })}>Stop at the gap</Button>
            <Button className="h-auto min-h-8 whitespace-normal py-2" variant="outline" onClick={() => setAttempt({ ...attempt, step: "feedback", keepLooking: true })}>Skip the deleted slot and check slot 4</Button>
          </>
        )}
        {attempt.step === "feedback" && (
          <>
            <p className="text-sm">{attempt.keepLooking
              ? "You kept searching past the deletion and found C. One detail to check in your explanation is how the table distinguishes a deletion from a slot that was never used."
              : "Stopping at slot 3 hides C too. Revisit which gaps are safe places to stop."}</p>
            <blockquote className="max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-panel-2 p-3 text-sm [overflow-wrap:anywhere]">{explanation}</blockquote>
            <p className="text-sm text-dim">Compare your explanation with this rule. Mark the slot as deleted so searches continue past it. A never-used slot still ends the search.</p>
            <Button variant="outline" onClick={() => { setExplanation(""); setAttempt({step: "predict"}); }}>Try again</Button>
            <Button variant="accent" onClick={onClose}>Back to studying</Button>
          </>
        )}
        {firstRun && attempt.step === "predict" && <Button variant="ghost" onClick={onClose}>Skip exercise</Button>}
        {firstRun && <AnalyticsConsent />}
      </DialogContent>
    </Dialog>
  );
}
