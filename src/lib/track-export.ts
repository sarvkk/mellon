import { visibleAnswerMarkdown } from "@/lib/answer-markdown";
import { ACP_AGENTS, type HarnessTurn } from "@/lib/acp/protocol";

export function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "mellon-track"
  );
}

export function formatTrackAsMarkdown(title: string, turns: HarnessTurn[]): string {
  const lines: string[] = [
    `# ${title}`,
    "",
    `_Exported from Mellon on ${new Date().toLocaleString()}_`,
    "",
  ];
  for (const turn of turns) {
    const label = ACP_AGENTS[turn.agentId]?.shortLabel ?? turn.agentId;
    lines.push("## Prompt", "", turn.prompt.trim(), "");
    lines.push(
      `### ${label}${turn.model ? ` (${turn.model})` : ""} · /${turn.learningMode}`,
      "",
      visibleAnswerMarkdown(turn.answerMarkdown).trim() || "_(no response)_",
      "",
      "---",
      "",
    );
  }
  return lines.join("\n");
}
