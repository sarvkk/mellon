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

function cleanSnippet(text: string, maxLen = 115): string {
  const flat = text
    .replace(/<mellon-concepts>[\s\S]*?<\/mellon-concepts>/gi, "")
    .replace(/```[\s\S]*?```/g, "[code]")
    .replace(/[#*_`>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Extracts honest generational lineage from completed turns.
 * - Skips streaming or unanswered turns.
 * - Never fabricates a failed attempt when none exists.
 * - Only marks "survived" when the tutor response indicates survival/passing.
 * - Preserves late generations (including final unmasking) instead of truncating after v3.
 */
export function extractScarTissueFromTurns(
  title: string,
  turns: readonly HarnessTurn[],
  concepts: readonly string[] = [],
): ScarTissueCardData {
  const generations: ScarTissueStep[] = [];
  let genIndex = 0;
  let canonSummary = "";

  for (const turn of turns) {
    if (turn.isStreaming) continue;
    const answer = (turn.answerMarkdown || "").trim();
    if (!answer) continue;

    // Skip the initial Phase 1 day-zero staging turn before v0 is submitted.
    if (generations.length === 0 && /survival spec|day zero|call for `?v0`?/i.test(answer)) {
      continue;
    }

    const hasUnmask = /unmask|map to the canon|phase 3|design delta|survived every/i.test(answer);
    const hasKill = /kill trace|broken invariant|violated|counterexample|broke `?v\d/i.test(answer);
    const hasSurvived =
      /\bsurvived\b(?!\s*:?\s*none|\s*:?\s*nothing)|\bpassed all\b|\binvariants hold\b|\bholds under\b/i.test(
        answer,
      );

    if (hasUnmask) {
      const canonMatch = answer.match(/(?:map to the canon|canonical|phase 3)[^\n]*\n+([^\n]+)/i);
      canonSummary = cleanSnippet(canonMatch?.[1] || answer, 150);
      generations.push({
        generation: `v${genIndex}`,
        attempt: cleanSnippet(turn.prompt, 92),
        verdict: "unmasked",
        detail: cleanSnippet(canonMatch?.[1] || answer, 108),
      });
      genIndex += 1;
      continue;
    }

    if (hasKill) {
      const killMatch =
        answer.match(/kill trace[:*\s-]+([^\n]+)/i) ??
        answer.match(/broken invariant[:*\s-]+([^\n]+)/i);
      generations.push({
        generation: `v${genIndex}`,
        attempt: cleanSnippet(turn.prompt, 92),
        verdict: "killed",
        detail: cleanSnippet(killMatch?.[1] || answer, 108),
      });
      genIndex += 1;
      continue;
    }

    if (turn.prompt.trim()) {
      generations.push({
        generation: `v${genIndex}`,
        attempt: cleanSnippet(turn.prompt, 92),
        verdict: hasSurvived ? "survived" : "probed",
        detail: cleanSnippet(answer, 108),
      });
      genIndex += 1;
    }
  }

  // Keep up to 8 generations: preserve v0 + the latest 7 so final unmasking is never dropped.
  const MAX_ROWS = 8;
  let visible = generations;
  let omittedCount = 0;
  if (generations.length > MAX_ROWS) {
    omittedCount = generations.length - MAX_ROWS;
    visible = [generations[0], ...generations.slice(generations.length - (MAX_ROWS - 1))];
  }

  const mode = turns[0]?.learningMode ?? "crucible";
  const lastDate = turns[turns.length - 1]?.createdAt;
  const dateLabel = lastDate
    ? new Date(lastDate).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

  const subtitle =
    generations.length === 0
      ? "No completed generations yet — submit v0 to record a kill-trace lineage"
      : `${generations.length} generation${generations.length === 1 ? "" : "s"} tested under adversarial friction`;

  return {
    title: title.trim() || "Crucible Lineage",
    subtitle,
    mode,
    dateLabel,
    generations: visible,
    omittedCount,
    concepts: concepts.slice(0, 6),
    canonSummary:
      canonSummary ||
      (generations.length > 0
        ? "Built from raw primitives via kill traces before unmasking canonical terminology."
        : "Run a Crucible track to record generational kill traces and canonical deltas."),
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

/**
 * Generates a self-contained SVG Scar-Tissue Card sized dynamically for up to 8
 * generations without silently dropping late iterations.
 */
export function buildScarTissueCardSvg(
  data: ScarTissueCardData,
  theme: "light" | "dark" = "dark",
): string {
  const palette =
    theme === "light"
      ? {
          bg: "#f7fafc",
          panel: "#ffffff",
          panelAlt: "#f1f5f9",
          border: "#dbe4ee",
          ink: "#0f172a",
          dim: "#475569",
          brand: "#0284c7",
          brandSoft: "#e0f2fe",
          kill: "#dc2626",
          killSoft: "#fee2e2",
          ok: "#16a34a",
          okSoft: "#dcfce7",
          unmask: "#7c3aed",
          unmaskSoft: "#ede9fe",
        }
      : {
          bg: "#090d14",
          panel: "#101723",
          panelAlt: "#162030",
          border: "#223047",
          ink: "#f1f5f9",
          dim: "#94a3b8",
          brand: "#38bdf8",
          brandSoft: "#0c2d42",
          kill: "#f87171",
          killSoft: "#35151a",
          ok: "#4ade80",
          okSoft: "#113122",
          unmask: "#c084fc",
          unmaskSoft: "#28183b",
        };

  const rows = data.generations;
  const startY = 166;
  const rowGap = 94;
  const contentHeight = rows.length > 0 ? rows.length * rowGap : 130;
  const pillY = Math.max(574, startY + contentHeight + 24);
  const footerY = pillY + 58;
  const totalHeight = footerY + 43;

  const stepsSvg =
    rows.length === 0
      ? `
        <g transform="translate(56, ${startY})">
          <rect x="0" y="0" width="1088" height="106" rx="14" fill="${palette.panel}" stroke="${palette.border}" stroke-dasharray="6 6" />
          <text x="544" y="48" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="16" font-weight="600" fill="${palette.ink}">No Crucible generations recorded yet</text>
          <text x="544" y="74" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="13.5" fill="${palette.dim}">Submit v0 in a Crucible session to record real kill traces and canonical unmasking.</text>
        </g>
      `
      : rows
          .map((step, idx) => {
            const y = startY + idx * rowGap;
            const badgeColor =
              step.verdict === "killed"
                ? palette.kill
                : step.verdict === "unmasked"
                  ? palette.unmask
                  : step.verdict === "survived"
                    ? palette.ok
                    : palette.brand;
            const badgeBg =
              step.verdict === "killed"
                ? palette.killSoft
                : step.verdict === "unmasked"
                  ? palette.unmaskSoft
                  : step.verdict === "survived"
                    ? palette.okSoft
                    : palette.brandSoft;
            const badgeText =
              step.verdict === "killed"
                ? "KILLED"
                : step.verdict === "unmasked"
                  ? "UNMASKED"
                  : step.verdict === "survived"
                    ? "SURVIVED"
                    : "PROBED";

            const connector =
              idx < rows.length - 1
                ? `<line x1="86" y1="${y + 52}" x2="86" y2="${y + rowGap}" stroke="${palette.border}" stroke-width="2" stroke-dasharray="4 4"/>`
                : "";

            return `
        ${connector}
        <g transform="translate(56, ${y})">
          <rect x="0" y="0" width="60" height="52" rx="10" fill="${palette.panelAlt}" stroke="${palette.border}" />
          <text x="30" y="31" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" font-weight="700" fill="${palette.ink}">${escapeXml(step.generation)}</text>
          <rect x="76" y="0" width="1012" height="76" rx="12" fill="${palette.panel}" stroke="${palette.border}" />
          <rect x="94" y="14" width="90" height="22" rx="6" fill="${badgeBg}" />
          <text x="139" y="29" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" fill="${badgeColor}">${badgeText}</text>
          <text x="198" y="30" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="15" font-weight="600" fill="${palette.ink}">${escapeXml(step.attempt)}</text>
          <text x="94" y="56" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="13.5" fill="${palette.dim}">${escapeXml(step.detail)}</text>
        </g>
      `;
          })
          .join("\n");

  const conceptPills = data.concepts
    .slice(0, 5)
    .map((label, idx) => {
      const x = 56 + idx * 214;
      return `
        <g transform="translate(${x}, ${pillY})">
          <rect x="0" y="0" width="202" height="32" rx="8" fill="${palette.brandSoft}" stroke="${palette.border}" />
          <text x="14" y="21" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="${palette.brand}">${escapeXml(cleanSnippet(label, 22))}</text>
        </g>
      `;
    })
    .join("\n");

  const omittedBanner =
    data.omittedCount > 0
      ? `<text x="1144" y="142" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="${palette.dim}">+${data.omittedCount} intermediate generation${data.omittedCount === 1 ? "" : "s"}</text>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${totalHeight}" viewBox="0 0 1200 ${totalHeight}" role="img" aria-label="${escapeXml(data.title)}">
  <rect width="1200" height="${totalHeight}" fill="${palette.bg}" />
  <rect x="24" y="24" width="1152" height="${totalHeight - 48}" rx="20" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5" />

  <!-- Header -->
  <rect x="56" y="52" width="152" height="28" rx="8" fill="${palette.brandSoft}" />
  <text x="132" y="70" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" fill="${palette.brand}">MELLON · /${escapeXml(data.mode.toUpperCase())}</text>
  <text x="1144" y="70" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12.5" fill="${palette.dim}">${escapeXml(data.dateLabel)}</text>

  <text x="56" y="114" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="30" font-weight="700" fill="${palette.ink}">${escapeXml(cleanSnippet(data.title, 58))}</text>
  <text x="56" y="142" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="15" fill="${palette.dim}">${escapeXml(cleanSnippet(data.subtitle, 105))}</text>
  ${omittedBanner}

  <!-- Generational lineage -->
  ${stepsSvg}

  <!-- Concept pills & footer -->
  ${conceptPills}
  <text x="56" y="${footerY}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12.5" fill="${palette.dim}">${escapeXml(cleanSnippet(data.canonSummary, 118))}</text>
  <text x="1144" y="${footerY}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="600" fill="${palette.dim}">scar-tissue card</text>
</svg>`;
}
