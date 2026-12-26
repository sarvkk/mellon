"use client";

import { z } from "zod";
import * as React from "react";
import { Switch } from "@base-ui/react/switch";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mellonStudyPackSchema, type MellonStudyPack } from "@/lib/study-packs";
import { StyledSelect } from "./settings/StyledSelect";

const field = "grid min-w-0 gap-1 text-xs font-medium text-ink";
const control = "border-line bg-canvas font-normal text-ink placeholder:text-dim md:text-xs";
const section = "space-y-3 border-t border-line pt-4";

function Choice({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <div className={field}>
      {label}
      <StyledSelect
        ariaLabel={label}
        value={value}
        options={Object.entries(options).map(([key, text]) => ({ value: key, label: text }))}
        onValueChange={onChange}
      />
    </div>
  );
}

function Toggle({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between text-[13px] font-semibold">
      {label}
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        className="flex h-5 w-9 items-center rounded-full border border-line bg-panel-2 px-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand data-checked:border-brand data-checked:bg-brand"
      >
        <Switch.Thumb className="size-3.5 rounded-full bg-dim transition-transform data-checked:translate-x-4 data-checked:bg-panel" />
      </Switch.Root>
    </label>
  );
}

const editorDraft = z.object({
  title: z.string(), kind: z.string(), mode: z.string(), difficulty: z.string(),
  quarantine: z.string(), hasSpec: z.boolean(), invariants: z.string(), hasLab: z.boolean(),
  language: z.string(), rows: z.array(z.number().int().nonnegative()).max(16),
  fields: z.record(z.string(), z.string()),
});

export function StudyPackEditorForm({ pack, onSave, onCancel }: {
  pack?: MellonStudyPack;
  onSave: (pack: MellonStudyPack) => Promise<void>;
  onCancel: () => void;
}) {
  const key = "mellon-pack-edit:v1:" + (pack ? "edit:" + pack.id : "new");
  const [draft] = React.useState(() => {
    try { return editorDraft.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null")).data; }
    catch { return undefined; }
  });
  const form = React.useRef<HTMLFormElement>(null);
  const spec = pack?.survivalSpec;
  const lab = pack?.referee;
  const [title, setTitle] = React.useState(draft?.title ?? pack?.title ?? "");
  const [kind, setKind] = React.useState<string>(draft?.kind ?? pack?.kind ?? "crucible");
  const [mode, setMode] = React.useState<string>(draft?.mode ?? pack?.mode ?? "crucible");
  const [difficulty, setDifficulty] = React.useState<string>(draft?.difficulty ?? pack?.difficulty ?? "deep");
  const [quarantine, setQuarantine] = React.useState<string>(draft?.quarantine ?? pack?.quarantineMode ?? "none");
  const [hasSpec, setHasSpec] = React.useState(draft?.hasSpec ?? !!spec);
  const [invariants, setInvariants] = React.useState(draft?.invariants ?? spec?.invariants.join("\n") ?? "");
  const [hasLab, setHasLab] = React.useState(draft?.hasLab ?? !!lab);
  const [language, setLanguage] = React.useState<string>(draft?.language ?? lab?.language ?? "python");
  const [rows, setRows] = React.useState(() => draft?.rows ?? pack?.concepts.map((_, i) => i) ?? []);
  const nextRow = React.useRef(Math.max(pack?.concepts.length ?? 0, ...rows.map(id => id + 1)));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");

  const saveDraft = React.useCallback(() => {
    if (!form.current || saving) return;
    const fields = Object.fromEntries(new FormData(form.current));
    try {
      sessionStorage.setItem(key, JSON.stringify({title, kind, mode, difficulty, quarantine, hasSpec,
        invariants, hasLab, language, rows, fields}));
    } catch { setError("Could not save this draft in the current tab."); }
  }, [saving, key, title, kind, mode, difficulty, quarantine, hasSpec, invariants, hasLab, language, rows]);
  React.useEffect(saveDraft, [saveDraft]);
  function clearDraft() {
    try { sessionStorage.removeItem(key); } catch { /* Storage disabled. */ }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const read = (name: string) => String(data.get(name) ?? "");
    const split = (text: string, separator = "\n") => text.split(separator).map((s) => s.trim()).filter(Boolean);
    const concepts = rows.map((id) => ({
      label: read(`label-${id}`).trim(),
      summary: read(`summary-${id}`),
      prompt: read(`prompt-${id}`).trim() || undefined,
    }));

    // Imported graph edges reference concept labels, so follow renames and removals.
    const labels = new Map(pack?.concepts.map((c, i) => [c.label, concepts[rows.indexOf(i)]?.label]));
    const edges = pack?.edges.flatMap((edge) => {
      const from = labels.has(edge.from) ? labels.get(edge.from) : edge.from;
      const to = labels.has(edge.to) ? labels.get(edge.to) : edge.to;
      return from && to ? [{ ...edge, from, to }] : [];
    });
    const parsed = mellonStudyPackSchema.safeParse({
      ...pack,
      id: pack?.id ?? `pack-${crypto.randomUUID()}`,
      title,
      tagline: read("tagline"),
      kind, mode, difficulty,
      quarantineMode: quarantine === "none" ? undefined : quarantine,
      estimatedMinutes: read("minutes") ? Number(read("minutes")) : undefined,
      tags: split(read("tags"), ","),
      starterPrompt: read("starterPrompt"),
      concepts, edges,
      survivalSpec: hasSpec ? {
        primitives: split(read("primitives")),
        invariants: split(invariants),
        adversaryPowers: split(read("adversaryPowers")),
      } : undefined,
      referee: hasLab ? {
        ...lab,
        language,
        starterCode: read("starterCode"),
        harnessCode: read("harnessCode"),
        hints: split(read("hints")),
      } : undefined,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(`${issue.path.join(".")} — ${issue.message}`);
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave(parsed.data);
      clearDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save study pack.");
      setSaving(false);
    }
  }

  return (
    <form ref={form} onInput={saveDraft} onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <fieldset disabled={saving} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>Title
              <Input autoFocus required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={control} />
            </label>
            <label className={field}>Tagline
              <Input name="tagline" required maxLength={220} defaultValue={draft?.fields.tagline ?? pack?.tagline} placeholder="What will the learner build or understand?" className={control} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Choice label="Kind" value={kind} options={{ crucible: "Crucible", roadmap: "Study", onboarding: "Onboarding" }}
              onChange={(next) => {
                setKind(next);
                setMode(next === "crucible" ? "crucible" : "plan");
              }} />
            <Choice label="Mode" value={mode} onChange={setMode}
              options={{ crucible: "/crucible", explain: "/explain", plan: "/plan", feynman: "/feynman", quiz: "/quiz", code: "/code" }} />
            <Choice label="Difficulty" value={difficulty} onChange={setDifficulty}
              options={{ starter: "Starter", practitioner: "Practitioner", deep: "Deep", research: "Research" }} />
            <Choice label="Quarantine" value={quarantine} onChange={setQuarantine}
              options={{ none: "None", blind: "Blind", "zero-black-box": "Zero-black-box" }} />
            <label className={field}>Estimated minutes
              <Input name="minutes" type="number" min={5} max={180} placeholder="5–180" defaultValue={draft?.fields.minutes ?? pack?.estimatedMinutes} className={control} />
            </label>
            <label className={`${field} sm:col-span-3`}>Tags
              <Input name="tags" defaultValue={draft?.fields.tags ?? pack?.tags.join(", ")} placeholder="Up to 8 tags, separated by commas" className={control} />
            </label>
          </div>
          <label className={field}>Starter prompt
            <Textarea name="starterPrompt" required minLength={10} maxLength={4000} defaultValue={draft?.fields.starterPrompt ?? pack?.starterPrompt}
              placeholder={`/${mode} Describe the task and how the first turn should begin…`} className={`${control} min-h-24`} />
          </label>
          <section className={section}>
            <Toggle label="Survival Spec" checked={hasSpec} onChange={setHasSpec} />
            <fieldset hidden={!hasSpec} disabled={!hasSpec} className="space-y-2">
              <p className="text-xs text-dim">Enter 1–6 items per field, one per line. Each item can be up to 200 characters.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={field}>Primitives
                  <Textarea name="primitives" required defaultValue={draft?.fields.primitives ?? spec?.primitives.join("\n")} placeholder="What can the learner use?" className={control} />
                </label>
                <label className={field}>Invariants
                  <Textarea required value={invariants} onChange={(e) => setInvariants(e.target.value)} placeholder="What must always hold?" className={control} />
                </label>
                <label className={field}>Adversary powers
                  <Textarea name="adversaryPowers" required defaultValue={draft?.fields.adversaryPowers ?? spec?.adversaryPowers.join("\n")} placeholder="What can go wrong?" className={control} />
                </label>
              </div>
            </fieldset>
          </section>
          <section className={section}>
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-semibold">Concepts <span className="font-normal text-dim">{rows.length}/16</span></h3>
              <Button type="button" size="xs" variant="outline" disabled={rows.length >= 16}
                onClick={() => setRows([...rows, nextRow.current++])}>
                <Plus aria-hidden />Add concept
              </Button>
            </div>
            {rows.map((id, index) => (
              <fieldset key={id} aria-label={`Concept ${index + 1}`} className="grid items-start gap-2 sm:grid-cols-[1fr_2fr_2fr_auto]">
                <label className={field}>Label
                  <Input name={`label-${id}`} required maxLength={80} defaultValue={draft?.fields[`label-${id}`] ?? pack?.concepts[id]?.label} className={control} />
                </label>
                <label className={field}>Summary
                  <Textarea name={`summary-${id}`} maxLength={220} defaultValue={draft?.fields[`summary-${id}`] ?? pack?.concepts[id]?.summary} className={control} />
                </label>
                <label className={field}>Recall prompt
                  <Textarea name={`prompt-${id}`} maxLength={280} defaultValue={draft?.fields[`prompt-${id}`] ?? pack?.concepts[id]?.prompt} className={control} />
                </label>
                <Button type="button" variant="ghost" size="xs" aria-label={`Remove concept ${index + 1}`}
                  className="text-danger sm:mt-5" onClick={() => setRows(rows.filter((row) => row !== id))}>
                  <Trash2 aria-hidden />
                </Button>
              </fieldset>
            ))}
          </section>
          <section className={section}>
            <Toggle label="Live Lab" checked={hasLab} onChange={setHasLab} />
            <fieldset hidden={!hasLab} disabled={!hasLab} className="space-y-3">
              <p className="text-xs text-dim">The lab shares the pack title and Survival Spec invariants.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={field}>Lab title
                  <Input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} className={control} />
                </label>
                <Choice label="Language" value={language} onChange={setLanguage}
                  options={{ python: "Python", javascript: "JavaScript", typescript: "TypeScript" }} />
                <label className={field}>Starter code
                  <Textarea name="starterCode" spellCheck={false} maxLength={12000} defaultValue={draft?.fields.starterCode ?? lab?.starterCode} className={`${control} min-h-40 font-mono`} />
                </label>
                <label className={field}>Harness code
                  <Textarea name="harnessCode" spellCheck={false} maxLength={16000} defaultValue={draft?.fields.harnessCode ?? lab?.harnessCode}
                    placeholder={language === "python" ? 'results = [{"name": "Check", "passed": True}]' : 'return [{ name: "Check", passed: true }]'}
                    className={`${control} min-h-40 font-mono`} />
                </label>
                <label className={field}>Lab invariants
                  <Textarea value={hasSpec ? invariants : ""} placeholder="Adding invariants enables Survival Spec" className={control}
                    onChange={(e) => { setHasSpec(true); setInvariants(e.target.value); }} />
                </label>
                <label className={field}>Hints
                  <Textarea name="hints" defaultValue={draft?.fields.hints ?? lab?.hints?.join("\n")} placeholder="Up to 4 hints, one per line" className={control} />
                </label>
              </div>
            </fieldset>
          </section>
        </div>
      </fieldset>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
        {draft && !error && <p className="mr-auto text-xs text-dim">Draft restored in this tab</p>}
        {error && <p role="alert" className="mr-auto text-xs text-danger">{error}</p>}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => { clearDraft(); onCancel(); }}>Discard draft</Button>
        <Button type="submit" variant="accent" size="sm" disabled={saving}>{saving ? "Saving…" : "Save Pack"}</Button>
      </div>
    </form>
  );
}
