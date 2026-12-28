import { stripConceptsBlock } from "./knowledge-graph";
import { stripAgentControlTags } from "./markdown-preprocess";

// Require an explicit question format. Ordinary numbered explanations stay inert.
export function quizChoices(markdown: string) {
  const lines = stripAgentControlTags(stripConceptsBlock(markdown)).trim().split(/\r?\n/);
  const start = lines.findLastIndex(line => /^\s*Choices:\s*$/i.test(line));
  if (start < 0) return [];
  const options = lines.slice(start + 1).filter(line => line.trim());
  if (options.length < 2 || options.length > 6) return [];
  for (const [index, line] of options.entries()) {
    const match = /^\s*(\d)[.)]\s+(\S.*)$/.exec(line);
    if (!match || Number(match[1]) !== index + 1) return [];
  }
  return options.map((_, i) => i + 1);
}
