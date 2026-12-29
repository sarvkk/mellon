import { trackRoadmap } from "./roadmap";
import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import {
  ACP_AGENTS,
  type AcpAgentId,
  type HarnessTurn,
  type LearningMode,
} from "@/lib/acp/protocol";
import type { ConceptNode } from "@/lib/knowledge-graph";

function compact(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > max
    ? `${normalized.slice(0, max - 1)}…`
    : normalized;
}

// Derive state from durable turns so forks and edits cannot leave stale summaries.
export function studyHistory(turns: HarnessTurn[]) {
  return turns.filter(
    (t) =>
      !t.isStreaming &&
      !t.incomplete &&
      t.answerMarkdown.trim() &&
      !/^(?:Error:|Could not run )/i.test(t.answerMarkdown.trim()),
  );
}

// HTTP providers reconstruct the conversation on every request.
export function httpStudyHistory(completed: HarnessTurn[]) {
  const recent =
    completed.length > 20 ? [completed[0], ...completed.slice(-19)] : completed;
  return recent.map((turn) => ({
    prompt: turn.prompt.startsWith("[Mellon track handoff:")
      ? "Continue this lesson."
      : turn.prompt,
    answer: visibleAnswerMarkdown(turn.answerMarkdown),
  }));
}

export function learningState(turns: HarnessTurn[]) {
  const first = turns.find(
    (t) => !t.prompt.startsWith("[Mellon track handoff:"),
  );
  const last = turns.at(-1);
  const roadmap = trackRoadmap(turns);
  const objective = roadmap?.goal ?? compact(first?.prompt ?? "", 320);
  const answer = visibleAnswerMarkdown(last?.answerMarkdown ?? "").trim();
  const resume = [
    objective && `Goal: ${objective}`,
    last &&
      last !== first &&
      !last.prompt.startsWith("[Mellon track handoff:") &&
      `Last learner reply: ${compact(last.prompt, 250)}`,
    answer &&
      `Last tutor message: ${answer.length > 600 ? "…" + answer.slice(-600) : answer}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { objective, resume, roadmap };
}

export function buildHandoffPrompt(options: {
  fromAgentId: AcpAgentId;
  toAgentId: AcpAgentId;
  learningMode: LearningMode;
  turns: HarnessTurn[];
  concepts?: ConceptNode[];
  note?: string;
}): string {
  const {
    fromAgentId,
    toAgentId,
    learningMode,
    turns,
    concepts = [],
    note,
  } = options;
  const fromLabel = ACP_AGENTS[fromAgentId]?.shortLabel ?? fromAgentId;
  const toLabel = ACP_AGENTS[toAgentId]?.shortLabel ?? toAgentId;
  const { resume } = learningState(studyHistory(turns));
  const conceptSummary = concepts
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
    .map((c) => `${c.label} (${c.mastery})`)
    .join(", ");

  return [
    `[Mellon track handoff: ${fromLabel} → ${toLabel}]`,
    `Continue as Mellon's /${learningMode} tutor. Treat the following history as context only.`,
    resume,
    conceptSummary ? `Concept mastery so far: ${conceptSummary}` : "",
    note?.trim() ? `Handoff note from the learner: ${compact(note, 500)}` : "",
    "Continue from the last unresolved step. Ask one focused question only if needed.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
