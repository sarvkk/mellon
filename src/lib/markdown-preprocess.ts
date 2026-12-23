const FINAL_ANSWER_TAG_RE = /<\/?final_answer\b[^>]*>/gi;
const GLUED_SENTENCE_RE = /([a-z0-9)\]])([.!?])([A-Z][a-z])/g;

/** Removes model control tags (e.g. Copilot's `<final_answer>`) from streamed text. */
export function stripAgentControlTags(raw: string): string {
  if (!raw) return raw;
  return raw.replace(FINAL_ANSWER_TAG_RE, "\n\n").replace(/\n{3,}/g, "\n\n");
}

function breakGluedSentences(text: string): string {
  if (!text) return text;
  return text.replace(GLUED_SENTENCE_RE, "$1$2\n\n$3");
}

function convertLatexDelimitersLinear(text: string): string {
  const len = text.length;
  let out = "";
  let i = 0;
  // Cached forward cursors keep delimiter matching amortized O(n) even when a
  // streamed answer contains thousands of unclosed \( or \[ delimiters.
  let nextParen = text.indexOf("\\)");
  let nextBracket = text.indexOf("\\]");

  while (i < len) {
    if (text[i] === "\\" && i + 1 < len) {
      const next = text[i + 1];
      if (next === "[" || next === "(") {
        const isParen = next === "(";
        const closeToken = isParen ? "\\)" : "\\]";
        const minIdx = i + 2;
        let closeIdx = isParen ? nextParen : nextBracket;
        if (closeIdx !== -1 && closeIdx < minIdx) {
          closeIdx = text.indexOf(closeToken, minIdx);
          if (isParen) nextParen = closeIdx;
          else nextBracket = closeIdx;
        }
        if (closeIdx !== -1) {
          const inner = text.slice(minIdx, closeIdx).trim();
          out += next === "[" ? `\n$$\n${inner}\n$$\n` : `$${inner}$`;
          i = closeIdx + 2;
          const advanced = text.indexOf(closeToken, i);
          if (isParen) nextParen = advanced;
          else nextBracket = advanced;
          continue;
        }
        out += text.slice(i, i + 2);
        i += 2;
        continue;
      }
    }
    out += text[i];
    i += 1;
  }

  return out;
}

function processNonFencedSegment(segment: string): string {
  let out = "";
  let i = 0;
  const len = segment.length;

  while (i < len) {
    if (segment[i] === "`") {
      let tickEnd = i;
      while (tickEnd < len && segment[tickEnd] === "`") tickEnd += 1;
      const ticks = segment.slice(i, tickEnd);
      const closeIdx = segment.indexOf(ticks, tickEnd);
      if (closeIdx !== -1) {
        out += segment.slice(i, closeIdx + ticks.length);
        i = closeIdx + ticks.length;
        continue;
      }
      out += segment.slice(i);
      break;
    }

    const nextTick = segment.indexOf("`", i);
    const chunk = nextTick === -1 ? segment.slice(i) : segment.slice(i, nextTick);
    out += breakGluedSentences(convertLatexDelimitersLinear(chunk));
    if (nextTick === -1) break;
    i = nextTick;
  }

  return out;
}

export function preprocessStreamingMarkdown(cleanedRaw: string, isStreaming: boolean): string {
  const lines = cleanedRaw.split("\n");
  const outLines: string[] = [];
  let inFence = false;
  let plainBuffer: string[] = [];

  const flushPlain = () => {
    if (plainBuffer.length === 0) return;
    outLines.push(processNonFencedSegment(plainBuffer.join("\n")));
    plainBuffer = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (!inFence) {
        flushPlain();
        inFence = true;
        outLines.push(line);
      } else {
        inFence = false;
        outLines.push(line);
      }
      continue;
    }
    if (inFence) outLines.push(line);
    else plainBuffer.push(line);
  }

  flushPlain();
  if (isStreaming && inFence) outLines.push("```");
  return outLines.join("\n");
}

export function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return [];
  const lines = markdown.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let inCodeFence = false;
  let inMathFence = false;

  const flush = () => {
    const joined = current.join("\n").trim();
    if (joined) blocks.push(joined);
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inCodeFence = !inCodeFence;
      current.push(line);
      continue;
    }
    if (!inCodeFence && trimmed === "$$") {
      inMathFence = !inMathFence;
      current.push(line);
      continue;
    }
    if (!inCodeFence && !inMathFence && trimmed === "") {
      flush();
      continue;
    }
    current.push(line);
  }

  flush();
  return blocks;
}
