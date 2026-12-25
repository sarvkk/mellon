import { z } from "zod";

export interface HumanTodoSegment {
  kind: "static" | "todo";
  id: string;
  text: string;
  indent: string;
  commentPrefix?: string;
  hint: string;
  initialValue: string;
  lineNumber: number;
}

const FULL_LINE_TODO_RE = /^(\s*)(\/\/|#|--)\s*TODO\(human\)\s*:?\s*(.*)$/i;
const TRAILING_TODO_RE = /^(\s*)(.+?)\s+(\/\/|#|--)\s*TODO\(human\)\s*:?\s*(.*)$/i;

/**
 * Splits a code block into static scaffold sections and editable `TODO(human)` slots.
 * Handles both full-line (`// TODO(human): ...`) and inline trailing (`x = 0; // TODO(human): ...`) markers.
 */
export function extractHumanTodoSegments(code: string): HumanTodoSegment[] {
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  const segments: HumanTodoSegment[] = [];
  let staticBuf: string[] = [];
  let staticStartLine = 1;
  let todoIdx = 0;

  const flushStatic = () => {
    if (staticBuf.length === 0) return;
    segments.push({
      kind: "static",
      id: `static-${segments.length}`,
      text: staticBuf.join("\n"),
      indent: "",
      hint: "",
      initialValue: "",
      lineNumber: staticStartLine,
    });
    staticBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fullMatch = line.match(FULL_LINE_TODO_RE);
    if (fullMatch) {
      flushStatic();
      todoIdx += 1;
      segments.push({
        kind: "todo",
        id: `todo-${todoIdx}`,
        text: "",
        indent: fullMatch[1] ?? "",
        commentPrefix: fullMatch[2] ?? "//",
        hint: (fullMatch[3] ?? "").trim() || "Implement this invariant",
        initialValue: "",
        lineNumber: i + 1,
      });
      staticStartLine = i + 2;
      continue;
    }

    const trailingMatch = line.match(TRAILING_TODO_RE);
    if (trailingMatch) {
      flushStatic();
      todoIdx += 1;
      segments.push({
        kind: "todo",
        id: `todo-${todoIdx}`,
        text: "",
        indent: trailingMatch[1] ?? "",
        commentPrefix: trailingMatch[3] ?? "//",
        hint: (trailingMatch[4] ?? "").trim() || "Replace placeholder with your invariant",
        initialValue: (trailingMatch[2] ?? "").trim(),
        lineNumber: i + 1,
      });
      staticStartLine = i + 2;
      continue;
    }

    if (staticBuf.length === 0) staticStartLine = i + 1;
    staticBuf.push(line);
  }
  flushStatic();
  return segments;
}

/**
 * Checks whether a code snippet produces at least one editable `TODO(human)` slot.
 * Derived directly from `extractHumanTodoSegments` so a 0/0 exercise cannot occur.
 */
export function hasHumanTodoMarkers(code: string): boolean {
  return extractHumanTodoSegments(code).some((seg) => seg.kind === "todo");
}

/**
 * Reassembles static segments + learner-filled `TODO(human)` answers into runnable code.
 */
export function assembleHumanTodoCode(
  segments: readonly HumanTodoSegment[],
  answers: Readonly<Record<string, string>>,
): string {
  return segments
    .map((seg) => {
      if (seg.kind === "static") return seg.text;
      const raw = answers[seg.id] ?? seg.initialValue;
      if (!raw.trim()) {
        return `${seg.indent}${seg.commentPrefix ?? "//"} TODO(human): ${seg.hint}`;
      }
      return raw
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => (line.trim() ? `${seg.indent}${line}` : ""))
        .join("\n");
    })
    .join("\n");
}

/* --------------------- Sandboxed Interactive Micro-Sim --------------------- */

/**
 * Wraps an agent-authored HTML/SVG/JS interactive simulation inside a strict
 * CSP document designed for `<iframe sandbox="allow-scripts">` (no network,
 * no storage, no parent DOM access).
 */
export function buildSandboxedSimDocument(
  snippet: string,
  theme?: "light" | "dark",
): string {
  const isFullHtml = /<!doctype\s+html|<html[\s>]/i.test(snippet);
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;">`;
  const themeColors =
    theme === "light"
      ? "color-scheme: light; --sim-bg: #f8fafc; --sim-fg: #0f172a;"
      : theme === "dark"
        ? "color-scheme: dark; --sim-bg: #0f172a; --sim-fg: #e2e8f0;"
        : "color-scheme: light dark; --sim-bg: #0f172a; --sim-fg: #e2e8f0;";
  const mediaFallback =
    theme === undefined
      ? "@media (prefers-color-scheme: light) { :root { --sim-bg: #f8fafc; --sim-fg: #0f172a; } }"
      : "";
  const baseStyle = `<style>
    :root { ${themeColors} font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
    ${mediaFallback}
    * { box-sizing: border-box; }
    body { margin: 0; padding: 14px; background: var(--sim-bg); color: var(--sim-fg); font-size: 13px; line-height: 1.5; }
    button, input, select { font: inherit; }
  </style>`;

  if (isFullHtml) {
    if (/<head[^>]*>/i.test(snippet)) {
      return snippet.replace(/<head[^>]*>/i, (m) => `${m}\n${cspMeta}`);
    }
    return `<!doctype html><html><head>${cspMeta}</head><body>${snippet}</body></html>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  ${cspMeta}
  ${baseStyle}
</head>
<body>
${snippet}
</body>
</html>`;
}

/* ------------------ Sandboxed Executable Crucible Referee ------------------ */

export const crucibleLabSpecSchema = z.object({
  title: z.string().trim().min(1).max(120).default("Executable Crucible Lab"),
  language: z.enum(["javascript", "typescript", "python"]).default("javascript"),
  starterCode: z.string().min(1).max(16_000),
  harnessCode: z.string().min(1).max(16_000),
  invariants: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
  hints: z.array(z.string().trim().min(1).max(320)).max(4).optional(),
  noHints: z.boolean().optional(),
  hintsUnlockAfter: z.number().int().min(1).max(10).optional(),
});

export type CrucibleLabSpec = z.infer<typeof crucibleLabSpecSchema>;

export interface LabHintState {
  availableHints: string[];
  noHintsMode: boolean;
  unlockThreshold: number;
  unlocked: boolean;
  attemptsRemaining: number;
}

const DEFAULT_HINT_UNLOCK_TRIES = 1;
const STRICT_NO_HINT_UNLOCK_TRIES = 3;

/**
 * Computes progressive hint availability for an interactive lab.
 * Standard mode unlocks hints after the first failed attempt; when the learner
 * explicitly opted out of hints (`noHints: true`), hints stay locked until
 * `hintsUnlockAfter` (default 3) failed attempts as a safety net.
 */
export function getLabHintState(
  spec: Pick<CrucibleLabSpec, "hints" | "noHints" | "hintsUnlockAfter">,
  failedAttempts: number,
): LabHintState {
  const noHintsMode = Boolean(spec.noHints);
  const unlockThreshold =
    spec.hintsUnlockAfter ??
    (noHintsMode ? STRICT_NO_HINT_UNLOCK_TRIES : DEFAULT_HINT_UNLOCK_TRIES);
  const safeFailures = Math.max(0, failedAttempts);
  const unlocked = safeFailures >= unlockThreshold;
  return {
    availableHints: spec.hints ?? [],
    noHintsMode,
    unlockThreshold,
    unlocked,
    attemptsRemaining: Math.max(0, unlockThreshold - safeFailures),
  };
}

export interface RefereeCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export function parseCrucibleLabBlock(rawJson: string): CrucibleLabSpec | null {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const res = crucibleLabSpecSchema.safeParse(parsed);
    return res.success ? res.data : null;
  } catch {
    return null;
  }
}

function escapeInlineScript(source: string): string {
  return source.replace(/<\/(script)/gi, "<\\/$1");
}

/**
 * Builds a locked-down iframe runner document that executes `learnerCode`
 * followed by `harnessCode` directly inside an inline `<script>` IIFE —
 * requiring NO `'unsafe-eval'`, NO network, and NO parent DOM access.
 * A separate bootstrap script captures syntax errors cleanly via `window.onerror`.
 */
export function buildRefereeIframeDocument(
  runId: string,
  learnerCode: string,
  harnessCode: string,
): string {
  const safeRunId = JSON.stringify(runId);
  const safeLearner = escapeInlineScript(learnerCode);
  const safeHarness = escapeInlineScript(harnessCode);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';" />
</head>
<body>
<script>
(function() {
  let settled = false;
  window.__mellonReport = function(msg) {
    if (settled) return;
    settled = true;
    try {
      window.parent.postMessage(
        Object.assign({ type: "mellon-referee-result", runId: ${safeRunId} }, msg),
        "*"
      );
    } catch (_) {}
  };
  window.addEventListener("error", function(ev) {
    const message = (ev && ev.message) || "Syntax or runtime error in submission.";
    window.__mellonReport({ ok: false, error: message, results: [] });
  });
  window.addEventListener("unhandledrejection", function(ev) {
    const reason = ev && ev.reason;
    const message = reason instanceof Error ? reason.message : String(reason || "Unhandled promise rejection");
    window.__mellonReport({ ok: false, error: message, results: [] });
  });
})();
</script>
<script>
(function() {
  const finish = function(raw) {
    if (!Array.isArray(raw)) {
      window.__mellonReport({
        ok: false,
        error: "Referee harness must return an array of { name, passed, detail }.",
        results: []
      });
      return;
    }
    const results = raw.map(function(item, i) {
      return {
        name: typeof item?.name === "string" ? item.name : "Invariant #" + (i + 1),
        passed: Boolean(item?.passed),
        detail: typeof item?.detail === "string" ? item.detail : String(item?.detail ?? "")
      };
    });
    window.__mellonReport({ ok: true, results: results });
  };
  try {
    const output = (function() {
${safeLearner}
;
${safeHarness}
    })();
    if (output && typeof output.then === "function") {
      output.then(finish, function(err) {
        window.__mellonReport({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          results: []
        });
      });
    } else {
      finish(output);
    }
  } catch (err) {
    window.__mellonReport({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      results: []
    });
  }
})();
</script>
</body>
</html>`;
}

/* --------------------- Composer Submission Event Bus ----------------------- */

type LabSubmitHandler = (promptText: string) => void;
const labSubscribers = new Set<LabSubmitHandler>();

export function subscribeLabSubmission(handler: LabSubmitHandler): () => void {
  labSubscribers.add(handler);
  return () => {
    labSubscribers.delete(handler);
  };
}

export function emitLabSubmission(promptText: string): boolean {
  if (labSubscribers.size === 0) return false;
  for (const fn of labSubscribers) fn(promptText);
  return true;
}
