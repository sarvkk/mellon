import { ACP_AGENTS, type AcpAgentId, type HarnessTurn, type LearningMode } from "@/lib/acp/protocol";
import type { ConceptNode } from "@/lib/knowledge-graph";

function compact(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

/**
 * Serializes a concise handoff summary into a prompt for the target agent's
 * fresh ACP session (recent exchanges, active learning mode, mastery state).
 */
export function buildHandoffPrompt(options: {
  fromAgentId: AcpAgentId;
  toAgentId: AcpAgentId;
  learningMode: LearningMode;
  turns: HarnessTurn[];
  concepts?: ConceptNode[];
  note?: string;
}): string {
  const { fromAgentId, toAgentId, learningMode, turns, concepts = [], note } = options;
  const fromLabel = ACP_AGENTS[fromAgentId]?.shortLabel ?? fromAgentId;
  const toLabel = ACP_AGENTS[toAgentId]?.shortLabel ?? toAgentId;
  const recent = turns.slice(-4);
  const exchangeSummary = recent
    .map(
      (turn, index) =>
        `${index + 1}. Learner: ${compact(turn.prompt, 220)}\n   Agent: ${compact(turn.answerMarkdown || "(no answer yet)", 520)}`,
    )
    .join("\n");
  const conceptSummary = concepts
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
    .map((c) => `${c.label} (${c.mastery})`)
    .join(", ");

  return [
    `[Mellon track handoff: ${fromLabel} → ${toLabel}]`,
    `You are taking over an active learning track from ${fromLabel}. Continue as Mellon's /${learningMode} tutor with the same learner profile and productive-friction style.`,
    exchangeSummary ? `Recent track exchanges:\n${exchangeSummary}` : "This track has no completed exchanges yet.",
    conceptSummary ? `Concept mastery so far: ${conceptSummary}` : "",
    note?.trim() ? `Handoff note from the learner: ${compact(note, 500)}` : "",
    "Acknowledge the handoff in one short line, then ask the learner one focused question to continue the track from where it left off.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
