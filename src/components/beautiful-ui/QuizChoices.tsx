"use client";

import * as React from "react";
import { quizChoices } from "@/lib/quiz-choices";
import { Button } from "@/components/ui/button";

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("textarea, input, select, [contenteditable=true], [role=textbox]"));
}

export function QuizChoices({ markdown, onAnswer }: {
  markdown: string;
  onAnswer: (prompt: string, mode: "quiz") => void;
}) {
  const choices = React.useMemo(() => quizChoices(markdown), [markdown]);
  const [choice, setChoice] = React.useState<number>();
  const group = React.useRef<HTMLDivElement>(null);
  const choiceRef = React.useRef(choice);
  React.useEffect(() => {
    choiceRef.current = choice;
  }, [choice]);
  const submit = React.useCallback(() => {
    const selected = choiceRef.current;
    if (selected) onAnswer("I choose option " + selected + ".", "quiz");
  }, [onAnswer]);

  React.useEffect(() => {
    if (!choices.length) return;
    const handle = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (document.querySelector('[role="dialog"],dialog[open],[role="menu"],[role="listbox"]')) return;
      if (isTypingTarget(e.target)) return;
      if (choices.includes(Number(e.key))) {
        e.preventDefault();
        const selected = Number(e.key);
        choiceRef.current = selected;
        setChoice(selected);
        group.current?.querySelector<HTMLButtonElement>("[data-confirm]")?.focus();
        return;
      }
      if (e.key === "Enter" && choiceRef.current) {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [choices, submit]);

  if (!choices.length) return null;
  return (
    <div ref={group} role="group" aria-label="Quiz answer" className="flex flex-wrap items-center gap-2 p-3">
      {choices.map(n => (
        <Button
          key={n}
          size="sm"
          variant={choice === n ? "accent" : "outline"}
          aria-label={"Option " + n}
          aria-pressed={choice === n}
          onClick={() => setChoice(n)}
        >
          {n}
        </Button>
      ))}
      <Button data-confirm size="sm" disabled={!choice} onClick={submit}>Next ↵</Button>
      <span className="text-xs text-dim">Choose 1–{choices.length}, then Enter</span>
    </div>
  );
}
