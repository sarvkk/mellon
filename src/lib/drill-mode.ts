export function isImplementationPrompt(question: string, label = ""): boolean {
  return [question, label].some(text =>
    /\b(?:implement|implementation|code|pseudocode|def|fn)\b/i.test(text) ||
    /\bwrite\b[^.!?]*\b(?:function|test|class|method|script|loop|algorithm|kernel|sampler)s?\b/i.test(text) ||
    /\b[a-z_]\w*\([^)]*\)/i.test(text)
  );
}

export function workspacePromptForDrill(target: { label: string; prompt: { question: string } }) {
  const { label, prompt: { question } } = target;
  const command = isImplementationPrompt(question, label)
    ? "/code"
    : "/quiz Test my recall and transfer on";
  return `${command} ${label}: ${question}`;
}

// Keep the same lines selected across successive indent and outdent operations.
export function indentSketch(text: string, start: number, end: number, outdent: boolean) {
  if (!outdent && start === end) {
    return { text: text.slice(0, start) + "  " + text.slice(end), start: start + 2, end: end + 2 };
  }
  const first = text.slice(0, start).lastIndexOf("\n") + 1;
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const newline = text.indexOf("\n", last);
  const limit = newline < 0 ? text.length : newline;
  const block = text.slice(first, limit);
  const edited = outdent ? block.replace(/^(?: {1,2}|\t)/gm, "") : block.replace(/^/gm, "  ");
  const delta = outdent ? -(block.match(/^(?: {1,2}|\t)/)?.[0].length ?? 0) : 2;
  const cursor = Math.max(first, start + delta);
  return {
    text: text.slice(0, first) + edited + text.slice(limit),
    start: cursor,
    end: start === end ? cursor : Math.max(cursor, end + edited.length - block.length),
  };
}
