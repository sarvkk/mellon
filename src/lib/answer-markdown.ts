import { stripAgentControlTags } from "./markdown-preprocess";

// A provider can split the control tag at any character, or insert spaces
// inside the name. Only complete blocks are eligible for JSON extraction.
const spaced = (word: string) => Array.from(word).join("\\s*");
const name = `${spaced("mellon")}(?:\\s*[-_])?\\s*${spaced("concepts")}`;
const open = `<\\s*${name}\\s*>`;
const close = `<\\s*/\\s*${name}\\s*>`;
export const CONCEPTS_BLOCK_RE = new RegExp(
  `${open}([\\s\\S]*?)${close}`,
  "gi",
);
const controlTail = /<\s*m\s*e\s*l\s*l\s*o\s*n(?=[\s?_:>-]|$)[\s\S]*$/i;
const hidden = /<\s*hidden\s*>[\s\S]*?(?:<\s*\/\s*hidden\s*>|$)/gi;
const orphanClose = new RegExp(close, "gi");

export function stripConceptsBlock(
  markdown: string,
  streaming = false,
): string {
  let text = markdown
    .replace(CONCEPTS_BLOCK_RE, "")
    .replace(controlTail, "")
    .replace(orphanClose, "")
    .replace(hidden, "");
  if (streaming) {
    const start = text.lastIndexOf("<");
    if (start >= 0) {
      const fragment = text
        .slice(start)
        .replace(/[\s_-]/g, "")
        .toLowerCase();
      if (
        ["<mellonconcepts>", "</mellonconcepts>", "<hidden>", "</hidden>"].some(
          (tag) => tag.startsWith(fragment),
        )
      ) {
        text = text.slice(0, start);
      }
    }
  }
  return text.trimEnd();
}

export function visibleAnswerMarkdown(
  markdown: string,
  streaming = false,
): string {
  return stripAgentControlTags(stripConceptsBlock(markdown, streaming));
}
