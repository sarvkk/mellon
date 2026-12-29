import { stripConceptsBlock, visibleAnswerMarkdown } from "@/lib/answer-markdown";
import type { HarnessTurn, LearningMode } from "@/lib/acp/protocol";

export interface ScarTissueStep {
  generation: string;
  attempt: string;
  verdict: "killed" | "survived" | "unmasked" | "probed";
  detail: string;
}

export interface ScarTissueCardData {
  title: string;
  subtitle: string;
  mode: LearningMode;
  dateLabel: string;
  generations: ScarTissueStep[];
  omittedCount: number;
  concepts: string[];
  canonSummary: string;
}

const labHeader = /^Here is my Crucible v(\d+) implementation/i;

function parseLab(prompt: string) {
  const header = prompt.match(labHeader);
  if (!header) return;
  const code = prompt.match(/```[^\n]*\n([\s\S]*?)```/)?.[1];
  const name = code?.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:def|function|class)\s+([\w$]+)/m)?.[1];
  const telemetry = prompt.split(/^Referee telemetry:\s*$/im)[1]?.split(/^(?:Captured stdout:|Respond as )/m)[0] ?? "";
  const checks = [...telemetry.matchAll(/^\s*-\s*\[(PASS|KILL|FAIL)\]\s*([^:\n]*)/gim)];
  const failed = checks.filter((check) => check[1].toUpperCase() !== "PASS");
  const summary = checks.length
    ? `${checks.length - failed.length}/${checks.length} checks passed${failed.length ? `, failed ${failed[0][2].trim()}` : ""}`
    : "No checks reported";
  return { index: Number(header[1]), name, summary };
}

function withoutBlocks(markdown: string) {
  return markdown.replace(/^[ \t]*`{3}[\s\S]*?(?:^[ \t]*`{3}|(?![\s\S]))/gm, "\n");
}

function cleanLine(line: string) {
  return line.replace(/^\s*(?:>\s*|[-+*]\s+)+/, "")
    .replace(/[*`]/g, "").replace(/\b__([^\n]+?)__\b/g, "$1")
    .replace(/\s+/g, " ").trim();
}

function answerProse(answer: string, verdict: ScarTissueStep["verdict"]) {
  const marker = verdict === "unmasked"
    ? /^(?:phase 3|map to the canon|canonical(?: mapping)?|unmask(?:ing|ed)?|design delta)\b/i
    : /^(?:kill trace|broken invariant|counterexample)\b/i;
  let first = "";
  let inSection = false;
  for (const raw of answer.split("\n")) {
    const line = cleanLine(raw);
    if (marker.test(line.replace(/^#+\s*/, ""))) inSection = true;
    if (line.startsWith("#")) continue;
    const prose = line
      .replace(/^(?:(?:phase 3|map to the canon|canonical(?: mapping)?|unmask(?:ing|ed)?|design delta|kill trace|broken invariant|counterexample|probed|survived|killed)\b[\s:.–—-]*)+/i, "")
      .trim();
    if (!/[\p{L}\p{N}]/u.test(prose)) continue;
    if (inSection) return prose;
    first ||= prose;
  }
  return first;
}

export function extractScarTissueFromTurns(
  title: string,
  turns: readonly HarnessTurn[],
  concepts: readonly string[] = [],
): ScarTissueCardData {
  const generations: ScarTissueStep[] = [];
  let genIndex = 0;
  let firstName: string | undefined;
  let canonSummary = "";

  for (const turn of turns) {
    const prompt = turn.prompt.trim();
    if (turn.isStreaming || !turn.answerMarkdown?.trim() || !prompt) continue;
    const lab = parseLab(prompt);
    const answer = withoutBlocks(visibleAnswerMarkdown(turn.answerMarkdown));
    if (!lab && !generations.length && /survival spec|day zero|call for `?v0`?/i.test(answer)) continue;

    let verdict: ScarTissueStep["verdict"] = "probed";
    if (/unmask|map to the canon|phase 3|design delta|survived every/i.test(answer)) {
      verdict = "unmasked";
    } else if (/kill trace|broken invariant|violated|counterexample|broke `?v\d/i.test(answer)) {
      verdict = "killed";
    } else if (/\bsurvived\b(?!\s*:?\s*(?:none|nothing))|\bpassed all\b|\binvariants hold\b|\bholds under\b/i.test(answer)) {
      verdict = "survived";
    }

    const prose = answerProse(answer, verdict);
    if (verdict === "unmasked") canonSummary = prose;
    firstName ??= lab?.name;
    genIndex = Math.max(genIndex, lab?.index ?? 0);
    const attempt = lab
      ? [lab.name || "Lab submission", prose && lab.summary].filter(Boolean).join(", ")
      : cleanLine(withoutBlocks(stripConceptsBlock(prompt))) || "Code submission";
    generations.push({
      generation: `v${genIndex++}`,
      attempt,
      verdict,
      detail: prose || lab?.summary || "No written feedback",
    });
  }

  const visible = generations.length > 8 ? [generations[0], ...generations.slice(-7)] : generations;
  const labels = concepts.map((label) => label.trim()).filter(Boolean).slice(0, 6);
  const cleanTitle = labHeader.test(title.trim()) ? "" : title.trim();
  return {
    title: cleanTitle || labels[0] || firstName || "Crucible Lineage",
    subtitle: generations.length ? `${generations.length} generation${generations.length === 1 ? "" : "s"} tested` : "",
    mode: turns[0]?.learningMode ?? "crucible",
    dateLabel: new Date(turns.at(-1)?.createdAt ?? Date.now()).toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric",
    }),
    generations: visible,
    omittedCount: generations.length - visible.length,
    concepts: labels,
    canonSummary,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const themes = {
  dark: {
    bg: "#090B0E", panel: "#111419", line: "#2A2E34", ink: "#F5F6F7", muted: "#AAAFB8",
    accent: "#D5F46A", killed: "#F87171", probed: "#C9A86A", survived: "#4ADE80",
  },
  light: {
    bg: "#FAFBF7", panel: "#F0F3EB", line: "#D9DDD4", ink: "#171B15", muted: "#545D53",
    accent: "#537008", killed: "#AC3921", probed: "#845C12", survived: "#15733C",
  },
};

const mono = "IBM Plex Mono, ui-monospace, SFMono-Regular, Menlo, monospace";
const mark = '<path d="M1103 322 C1121 217 1221 132 1322 132 C1441 132 1542 226 1542 344 C1542 367 1527 383 1504 383 C1477 383 1461 357 1444 327 C1425 291 1414 268 1386 271 C1354 271 1338 303 1319 330 C1301 354 1284 363 1263 351 C1242 340 1223 314 1201 302 C1168 282 1136 293 1103 322 Z"/><path d="M1119 422 C1117 392 1136 370 1166 370 C1200 371 1221 403 1244 420 C1266 438 1285 445 1308 433 C1338 416 1356 369 1400 369 C1427 369 1440 390 1457 412 C1479 439 1506 444 1535 425 C1509 523 1428 594 1323 594 C1219 594 1138 516 1119 422 Z"/>';

// SVG exports have no layout engine. Allow for slightly wider system font fallbacks.
function textWidth(text: string, size: number) {
  let em = 0;
  for (const ch of text) {
    if (/[ilI.,'!:;|\s]/.test(ch)) em += 0.34;
    else if (/[MWmw@%]/.test(ch)) em += 0.95;
    else if (ch.charCodeAt(0) > 255) em += 1.1;
    else em += /[A-Z]/.test(ch) ? 0.76 : 0.63;
  }
  return Math.ceil(em * size);
}

function wrap(text: string, size: number, width: number, limit = 2) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) <= width - size) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // Only split a word when it cannot fit even on an empty line.
    for (const ch of word) {
      if (textWidth(line + ch, size) > width - size) {
        lines.push(line);
        line = "";
      }
      if (lines.length === limit) {
        lines[limit - 1] += "…";
        return lines;
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildScarTissueCardSvg(
  data: ScarTissueCardData,
  theme: "light" | "dark" = "dark",
): string {
  const color = themes[theme];
  const rule = (y: number) => `<path d="M56 ${y + 0.5}h1088" stroke="${color.line}"/>`;
  const textLines = (lines: string[], x: number, y: number, leading: number, attrs: string) =>
    lines.map((line, i) => `<text x="${x}" y="${y + i * leading}" ${attrs}>${escapeXml(line)}</text>`).join("\n");

  const title = wrap(data.title, 42, 1088);
  const subtitle = wrap(data.subtitle, 21, data.omittedCount ? 790 : 1088);
  let y = 129 + title.length * 49;
  const header = `
    <g transform="translate(55 36) scale(.09) translate(-1087 -123)" fill="${color.accent}">${mark}</g>
    <text x="109" y="70" font-size="36" font-weight="680" letter-spacing="-0.055em">mellon</text>
    <g font-family="${mono}" font-size="17" text-anchor="end">
      <text x="980" y="64" fill="${color.accent}">/${escapeXml(data.mode)}</text>
      <text x="1144" y="64" fill="${color.muted}">${escapeXml(data.dateLabel)}</text>
    </g>
    ${rule(106)}
    ${textLines(title, 56, 163, 49, 'font-size="42" font-weight="640" letter-spacing="-0.045em"')}
    ${textLines(subtitle, 56, y + 21, 28, `font-size="21" fill="${color.muted}"`)}
    ${data.omittedCount ? `<text x="1144" y="${y + 21}" text-anchor="end" font-size="17" fill="${color.muted}">${data.omittedCount} intermediate steps hidden</text>` : ""}`;
  y += subtitle.length * 28 + 27;

  const rows = data.generations.map((step, index) => {
    const attempt = wrap(step.attempt, 22, 825);
    const detail = wrap(step.detail, 19, 825);
    const height = 38 + attempt.length * 29 + detail.length * 26;
    const top = y;
    y += height + 12;
    const last = index === data.generations.length - 1;
    const highlight = step.verdict === "unmasked" || (last && step.verdict === "survived");
    const status = step.verdict === "unmasked" ? color.accent : color[step.verdict];
    return `
      <g transform="translate(56 ${top})">
        ${last ? "" : `<path d="M25.5 57V${height + 29}" stroke="${color.line}"/>`}
        <text x="25" y="41" text-anchor="middle" font-family="${mono}" font-size="20">${escapeXml(step.generation)}</text>
        <rect x="68" width="1020" height="${height}" rx="15" fill="${color.panel}"/>
        ${highlight ? '<rect x="90" y="18" width="116" height="34" rx="9" fill="#D5F46A"/>' : ""}
        <text x="148" y="41" text-anchor="middle" font-family="${mono}" font-weight="600" font-size="17" fill="${highlight ? "#151910" : status}">${step.verdict.toUpperCase()}</text>
        ${textLines(attempt, 232, 42, 29, 'font-size="22" font-weight="600" letter-spacing="-0.02em"')}
        ${textLines(detail, 232, 42 + attempt.length * 29, 26, `font-size="19" fill="${color.muted}"`)}
      </g>`;
  });
  if (!rows.length) {
    rows.push(`<text x="56" y="${y + 20}" font-size="22">No Crucible generations recorded yet</text>`);
    y += 55;
  }

  const summary = data.canonSummary.trim();
  const showSummary = summary && !data.generations.some((row) => row.detail.trim() === summary);
  const footer: string[] = [];
  if (showSummary || data.concepts.length) {
    footer.push(rule(y + 17));
    y += 42;
  }
  if (showSummary) {
    const lines = wrap(summary, 20, 1088);
    footer.push(textLines(lines, 56, y + 18, 27, 'font-size="20"'));
    y += lines.length * 27 + 12;
  }

  let x = 56;
  let rowHeight = 0;
  for (const label of data.concepts) {
    const lines = wrap(label, 17, 1056, Infinity);
    const width = Math.max(...lines.map((line) => textWidth(line, 17))) + 32;
    if (x + width > 1144) {
      y += rowHeight + 10;
      x = 56;
      rowHeight = 0;
    }
    const height = 16 + lines.length * 23;
    footer.push(`<g transform="translate(${x} ${y})">
      <rect width="${width}" height="${height}" rx="10" fill="${color.panel}" stroke="${color.line}"/>
      ${textLines(lines, width / 2, 26, 23, `font-size="17" text-anchor="middle" fill="${color.muted}"`)}
    </g>`);
    rowHeight = Math.max(rowHeight, height);
    x += width + 10;
  }
  const height = y + rowHeight + 40;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}" role="img" aria-label="${escapeXml(data.title)}"
  font-family="Inter Variable, Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" fill="${color.ink}">
  <rect width="1200" height="${height}" fill="${color.bg}"/>
  ${header}
  ${rows.join("\n")}
  ${footer.join("\n")}
</svg>`;
}

// Deliberately takes no track, code, test output or learner input.
export function labShare(failures = 0, checks = 0) {
  const title = "I passed a Mellon lab";
  const link = "https://mellonlab.space";
  return {
    text: title + " · " + link,
    svg: buildScarTissueCardSvg({
      title, subtitle: link, dateLabel: "", mode: "crucible", omittedCount:0,
      generations: [
        ...(failures > 0 ? [{
          generation: "↻", attempt: "Revise and retry", verdict: "killed" as const,
          detail: failures + (failures === 1 ? " failed attempt" : " failed attempts"),
        }] : []),
        {generation: "✓", attempt: "Run tests", verdict: "survived",
          detail: checks ? checks + (checks === 1 ? " check passed" : " checks passed") : "All checks passed"},
      ],
      concepts:[], canonSummary:"",
    }),
  };
}
