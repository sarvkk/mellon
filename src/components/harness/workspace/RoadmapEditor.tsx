import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { roadmapSchema, type Roadmap } from "@/lib/roadmap";

export function RoadmapEditor({
  plan,
  onSave,
  onClose,
}: {
  plan: Roadmap;
  onSave: (value: Roadmap) => void;
  onClose: () => void;
}) {
  const [goal, setGoal] = useState(plan.goal);
  const [steps, setSteps] = useState([
    ...plan.done,
    ...(plan.current ? [plan.current] : []),
    ...plan.next,
  ]);
  const [count, setCount] = useState(plan.done.length);
  const [optional, setOptional] = useState(plan.optional);
  const parsed = roadmapSchema.safeParse({
    goal,
    done: steps.slice(0, count),
    current: steps[count] ?? null,
    next: steps.slice(count + 1),
    optional,
  });
  function move(i: number, to: number) {
    const copy = steps.slice();
    copy.splice(to, 0, ...copy.splice(i, 1));
    setSteps(copy);
  }
  function remove(i: number) {
    setSteps(steps.filter((_, index) => index !== i));
    if (i < count) setCount(count - 1);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogTitle>Edit roadmap</DialogTitle>
        <DialogDescription>
          Set the current step. Earlier steps count as complete. Skip moves a
          step to optional study.
        </DialogDescription>
        <div className="max-h-[55dvh] overflow-y-auto space-y-3 p-1">
          <label className="block text-xs font-medium">
            Goal
            <Input
              className="mt-1"
              maxLength={240}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
          {steps.map((step, i) => (
            <div className="flex items-center gap-1" key={i}>
              <Button
                variant="ghost"
                size="sm"
                className={`w-16 ${i === count ? "text-brand" : "text-dim"}`}
                onClick={() => setCount(i)}
                aria-label={`Make step ${i + 1} current`}
              >
                {i < count ? "Done" : i === count ? "Current" : "Next"}
              </Button>
              <Input
                aria-label={`Step ${i + 1}`}
                maxLength={96}
                value={step}
                onChange={(e) =>
                  setSteps(steps.map((v, j) => (i === j ? e.target.value : v)))
                }
              />
              {[-1, 1].map((dir) => (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  key={dir}
                  disabled={
                    i + dir < 0 ||
                    i + dir >= steps.length ||
                    i < count !== i + dir < count
                  }
                  aria-label={`Move step ${i + 1} ${dir < 0 ? "up" : "down"}`}
                  onClick={() => move(i, i + dir)}
                >
                  {dir < 0 ? <ArrowUp /> : <ArrowDown />}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                disabled={optional.length >= 6 || steps.length === 1}
                onClick={() => {
                  setOptional([...optional, step]);
                  remove(i);
                }}
              >
                Skip
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove step ${i + 1}`}
                onClick={() => remove(i)}
              >
                <X />
              </Button>
            </div>
          ))}
          <div className="flex justify-between">
            <Button
              variant="outline"
              size="sm"
              disabled={steps.length >= 16}
              onClick={() => setSteps([...steps, ""])}
            >
              <Plus /> Add step
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={count === steps.length}
              onClick={() => setCount(count + 1)}
            >
              Complete current
            </Button>
          </div>
          {optional.length > 0 && <p className="text-xs text-dim">Optional</p>}
          {optional.map((step, i) => (
            <div className="flex gap-1 items-center" key={i}>
              <Input
                aria-label={`Optional step ${i + 1}`}
                value={step}
                maxLength={96}
                onChange={(e) =>
                  setOptional(
                    optional.map((v, j) => (i === j ? e.target.value : v)),
                  )
                }
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={steps.length >= 16}
                onClick={() => {
                  setSteps([...steps, step]);
                  setOptional(optional.filter((_, j) => i !== j));
                }}
              >
                Restore
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove optional step ${i + 1}`}
                onClick={() => setOptional(optional.filter((_, j) => i !== j))}
              >
                <X />
              </Button>
            </div>
          ))}
        </div>
        {!parsed.success && (
          <p role="alert" className="text-xs text-danger">
            Enter a goal and at least one step. Give every step a unique title.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!parsed.success}
            onClick={() => {
              if (parsed.success) {
                onSave(parsed.data);
                onClose();
              }
            }}
          >
            Save roadmap
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
