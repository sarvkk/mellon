import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getMellonHome } from "./backup";
import { readJsonWithBackupFallback, writeFileAtomicSync } from "./fs-atomic";
import { isGitRepository } from "./checkpoints";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 8 * 1024 * 1024;
const TEST_TIMEOUT_MS = 60_000;

export type FlightMode = "sabotage" | "reconstruct" | "red-team";
export type FlightStatus = "active" | "passed" | "aborted";

export interface ExtractedFunction {
  name: string;
  startLine: number;
  endLine: number;
  bodyStartOffset: number;
  bodyEndOffset: number;
  signature: string;
}

export interface FlightCandidateFile {
  relativePath: string;
  language: string;
  lineCount: number;
  functions: Array<{ name: string; startLine: number; endLine: number }>;
  reason?: string;
}

export interface DiffHunkSummary {
  file: string;
  additions: number;
  deletions: number;
  excerpt: string;
}

export interface FlightSessionRecord {
  id: string;
  projectPath: string;
  projectId?: string;
  mode: FlightMode;
  status: FlightStatus;
  worktreePath: string;
  targetFile: string;
  targetSymbol?: string;
  conceptLabel: string;
  testCommand: string;
  sabotageKind: string;
  sabotageSummary: string;
  originalContent: string;
  mutatedContent: string;
  baselinePassed: boolean;
  failingSymptom: string;
  hypothesis?: string;
  confidence?: 1 | 2 | 3 | 4;
  attempts: number;
  lastTestOutput?: string;
  lastTestPassed?: boolean;
  lastDurationMs?: number;
  createdAt: string;
  completedAt?: string;
}

/** Client-safe view of a FlightSession (redacts sabotage details until debrief). */
export interface PublicFlightSession {
  id: string;
  projectPath: string;
  mode: FlightMode;
  status: FlightStatus;
  worktreePath: string;
  targetFile: string;
  targetSymbol?: string;
  conceptLabel: string;
  testCommand: string;
  baselinePassed: boolean;
  failingSymptom: string;
  currentContent: string;
  hypothesis?: string;
  confidence?: 1 | 2 | 3 | 4;
  attempts: number;
  lastTestOutput?: string;
  lastTestPassed?: boolean;
  lastDurationMs?: number;
  createdAt: string;
  completedAt?: string;
  /** Only populated once status is "passed" or "aborted". */
  debrief?: {
    sabotageKind: string;
    sabotageSummary: string;
    originalContent: string;
    mutatedContent: string;
  };
}

function flightsStorePath(): string {
  return path.join(getMellonHome(), "flights.json");
}

function readFlightRecords(): FlightSessionRecord[] {
  const raw = readJsonWithBackupFallback<{ sessions?: FlightSessionRecord[] }>(flightsStorePath());
  return Array.isArray(raw?.sessions) ? raw.sessions : [];
}

function writeFlightRecords(sessions: FlightSessionRecord[]): void {
  writeFileAtomicSync(
    flightsStorePath(),
    `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), sessions: sessions.slice(0, 40) }, null, 2)}\n`,
    { backup: true },
  );
}

export function getFlightRecord(id: string): FlightSessionRecord | null {
  return readFlightRecords().find((s) => s.id === id) ?? null;
}

export function listFlightRecords(projectPath?: string): FlightSessionRecord[] {
  const all = readFlightRecords();
  if (!projectPath) return all;
  const resolved = path.resolve(projectPath);
  return all.filter((s) => path.resolve(s.projectPath) === resolved);
}

function saveFlightRecord(record: FlightSessionRecord): void {
  const list = readFlightRecords();
  const idx = list.findIndex((s) => s.id === record.id);
  if (idx >= 0) list[idx] = record;
  else list.unshift(record);
  writeFlightRecords(list);
}

export function toPublicFlightSession(record: FlightSessionRecord): PublicFlightSession {
  let currentContent = record.mutatedContent;
  if (record.status === "active" && record.worktreePath) {
    try {
      const targetFull = resolveWorktreeFile(record.worktreePath, record.targetFile);
      if (fs.existsSync(targetFull)) {
        currentContent = fs.readFileSync(targetFull, "utf8");
      }
    } catch {
      // fall back to mutatedContent
    }
  }

  const base: PublicFlightSession = {
    id: record.id,
    projectPath: record.projectPath,
    mode: record.mode,
    status: record.status,
    worktreePath: record.worktreePath,
    targetFile: record.targetFile,
    targetSymbol: record.targetSymbol,
    conceptLabel: record.conceptLabel,
    testCommand: record.testCommand,
    baselinePassed: record.baselinePassed,
    failingSymptom: record.failingSymptom,
    currentContent,
    hypothesis: record.hypothesis,
    confidence: record.confidence,
    attempts: record.attempts,
    lastTestOutput: record.lastTestOutput,
    lastTestPassed: record.lastTestPassed,
    lastDurationMs: record.lastDurationMs,
    createdAt: record.createdAt,
    completedAt: record.completedAt,
  };

  if (record.status !== "active") {
    base.debrief = {
      sabotageKind: record.sabotageKind,
      sabotageSummary: record.sabotageSummary,
      originalContent: record.originalContent,
      mutatedContent: record.mutatedContent,
    };
  }
  return base;
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
  };
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const res = await execFileAsync("git", args, {
    cwd,
    timeout: 20_000,
    maxBuffer: MAX_BUFFER,
    env: gitEnv(),
    encoding: "utf8",
  });
  return res.stdout;
}

/**
 * Validates and resolves a relative file path inside a worktree, preventing
 * path traversal and symlink escapes.
 */
export function resolveWorktreeFile(worktreeRoot: string, relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath)) {
    throw new Error("Flight target file must be a relative path.");
  }
  const normalized = path.posix.normalize(relativePath.replace(/\\/g, "/"));
  if (normalized.startsWith("../") || normalized === ".." || normalized.includes("/../")) {
    throw new Error("Unsafe relative path.");
  }
  const realRoot = fs.realpathSync(path.resolve(worktreeRoot));
  const candidate = path.resolve(realRoot, normalized);
  if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
    throw new Error("Target file escapes worktree root.");
  }
  if (fs.existsSync(candidate)) {
    const realFile = fs.realpathSync(candidate);
    if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep)) {
      throw new Error("Target symlink escapes worktree root.");
    }
    return realFile;
  }
  // Walk up to the nearest existing ancestor directory so symlinks cannot escape
  // when creating a file that does not exist yet.
  let ancestor = path.dirname(candidate);
  while (ancestor !== realRoot && ancestor.startsWith(realRoot + path.sep) && !fs.existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  if (fs.existsSync(ancestor)) {
    const realAncestor = fs.realpathSync(ancestor);
    if (realAncestor !== realRoot && !realAncestor.startsWith(realRoot + path.sep)) {
      throw new Error("Target symlink escapes worktree root.");
    }
  }
  return candidate;
}

/**
 * Detects a sensible local test command for a registered repository.
 */
export function detectTestCommand(repoPath: string): string {
  const pkgPath = path.join(repoPath, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, string>;
      };
      if (pkg.scripts?.test) {
        if (fs.existsSync(path.join(repoPath, "pnpm-lock.yaml"))) return "pnpm test";
        if (fs.existsSync(path.join(repoPath, "yarn.lock"))) return "yarn test";
        if (fs.existsSync(path.join(repoPath, "bun.lockb")) || fs.existsSync(path.join(repoPath, "bun.lock"))) {
          return "bun test";
        }
        return "npm test";
      }
    } catch {
      // ignore invalid package.json
    }
  }
  if (fs.existsSync(path.join(repoPath, "Cargo.toml"))) return "cargo test";
  if (fs.existsSync(path.join(repoPath, "go.mod"))) return "go test ./...";
  if (
    fs.existsSync(path.join(repoPath, "pyproject.toml")) ||
    fs.existsSync(path.join(repoPath, "pytest.ini"))
  ) {
    return "pytest";
  }
  return "pnpm test";
}

/**
 * Parses a command string into argv tokens without invoking a shell when simple,
 * or executes cleanly with bounded output & timeout inside the isolated worktree.
 */
export async function runTestCommand(
  worktreePath: string,
  command: string,
  timeoutMs = TEST_TIMEOUT_MS,
): Promise<{ passed: boolean; exitCode: number; output: string; durationMs: number }> {
  const trimmed = command.trim();
  if (!trimmed) {
    return { passed: false, exitCode: 1, output: "Empty test command.", durationMs: 0 };
  }
  const started = Date.now();
  const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
  const shellArgs = process.platform === "win32" ? ["/c", trimmed] : ["-c", trimmed];

  // Strip parent harness / test-runner env vars so child test runners (e.g.
  // `node --test`, Electron, Next.js) never misdetect recursive execution.
  const childEnv: NodeJS.ProcessEnv = { ...process.env, CI: "1", FORCE_COLOR: "0" };
  delete childEnv.NODE_TEST_CONTEXT;
  delete childEnv.ELECTRON_RUN_AS_NODE;
  delete childEnv.NEXT_RUNTIME;
  delete childEnv.JEST_WORKER_ID;
  delete childEnv.VITEST;

  try {
    const res = await execFileAsync(shell, shellArgs, {
      cwd: worktreePath,
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      env: childEnv,
      encoding: "utf8",
    });
    const combined = `${res.stdout || ""}${res.stderr ? `\n${res.stderr}` : ""}`.trim();
    return {
      passed: true,
      exitCode: 0,
      output: combined.slice(-6000) || "All tests passed (exit 0).",
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string; killed?: boolean };
    const combined = `${e.stdout || ""}\n${e.stderr || ""}`.trim() || e.message || "Test command failed.";
    const exitCode = typeof e.code === "number" ? e.code : 1;
    return {
      passed: false,
      exitCode,
      output: e.killed
        ? `Test command timed out after ${Math.round(timeoutMs / 1000)}s.\n${combined.slice(-4000)}`
        : combined.slice(-6000),
      durationMs: Date.now() - started,
    };
  }
}

/* --------------- Function Extraction & Semantic Fault Injection ------------- */

/**
 * Brace-balanced extractor for top-level / exported JS/TS/Rust/Go/C-like functions
 * suitable for Surgical Reconstruction or targeted Sabotage.
 */
export function extractTargetFunctions(source: string): ExtractedFunction[] {
  const results: ExtractedFunction[] = [];
  const fnRe =
    /(?:^|\n)[ \t]*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>{}]*>)?\s*\([^)]*\)(?:\s*:\s*[^{=;]+)?\s*\{/g;

  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(source)) !== null) {
    const name = match[1];
    const openBraceIdx = match.index + match[0].length - 1;
    let depth = 1;
    let i = openBraceIdx + 1;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;

    while (i < source.length && depth > 0) {
      const ch = source[i];
      const next = source[i + 1];
      if (inLineComment) {
        if (ch === "\n") inLineComment = false;
      } else if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          i += 1;
        }
      } else if (inSingle) {
        if (ch === "\\") i += 1;
        else if (ch === "'") inSingle = false;
      } else if (inDouble) {
        if (ch === "\\") i += 1;
        else if (ch === '"') inDouble = false;
      } else if (inTemplate) {
        if (ch === "\\") i += 1;
        else if (ch === "`") inTemplate = false;
      } else {
        if (ch === "/" && next === "/") {
          inLineComment = true;
          i += 1;
        } else if (ch === "/" && next === "*") {
          inBlockComment = true;
          i += 1;
        } else if (ch === "'") inSingle = true;
        else if (ch === '"') inDouble = true;
        else if (ch === "`") inTemplate = true;
        else if (ch === "{") depth += 1;
        else if (ch === "}") depth -= 1;
      }
      i += 1;
    }

    if (depth !== 0) continue;
    const closeBraceIdx = i - 1;
    const startLine = source.slice(0, match.index + (match[0].startsWith("\n") ? 1 : 0)).split("\n").length;
    const endLine = source.slice(0, closeBraceIdx + 1).split("\n").length;
    const bodyLines = endLine - startLine + 1;
    if (bodyLines < 4 || bodyLines > 90) continue;

    results.push({
      name,
      startLine,
      endLine,
      bodyStartOffset: openBraceIdx + 1,
      bodyEndOffset: closeBraceIdx,
      signature: match[0].trim(),
    });
  }
  return results;
}

export interface SemanticMutation {
  kind: string;
  summary: string;
  lineNumber: number;
  mutatedContent: string;
}

/**
 * Generates realistic single-invariant semantic mutations (boundary off-by-one,
 * comparator flips, guard inversions, min/max swaps, logical operator flips)
 * strictly on executable lines (skipping imports, comments, type declarations).
 */
export function generateSemanticMutations(
  source: string,
  targetSymbol?: string,
  maxCandidates = 14,
): SemanticMutation[] {
  const lines = source.split("\n");
  let minLine = 1;
  let maxLine = lines.length;
  if (targetSymbol) {
    const fn = extractTargetFunctions(source).find((f) => f.name === targetSymbol);
    if (fn) {
      minLine = fn.startLine;
      maxLine = fn.endLine;
    }
  }

  const rules: Array<{
    kind: string;
    pattern: RegExp;
    replace: string;
    describe: (line: number) => string;
  }> = [
    {
      kind: "boundary-comparator",
      pattern: /(<=)/,
      replace: "<",
      describe: (line) => `Relaxed inclusive boundary <= to < on line ${line} (edge-case off-by-one).`,
    },
    {
      kind: "boundary-comparator",
      pattern: /(>=)/,
      replace: ">",
      describe: (line) => `Relaxed inclusive boundary >= to > on line ${line} (edge-case off-by-one).`,
    },
    {
      kind: "equality-flip",
      pattern: /(===)/,
      replace: "!==",
      describe: (line) => `Inverted strict equality === to !== on line ${line}.`,
    },
    {
      kind: "clamp-inversion",
      pattern: /\bMath\.min\(/,
      replace: "Math.max(",
      describe: (line) => `Swapped Math.min to Math.max on line ${line} (broken ceiling/clamp invariant).`,
    },
    {
      kind: "clamp-inversion",
      pattern: /\bMath\.max\(/,
      replace: "Math.min(",
      describe: (line) => `Swapped Math.max to Math.min on line ${line} (broken floor/clamp invariant).`,
    },
    {
      kind: "logical-operator",
      pattern: /(\s&&\s)/,
      replace: " || ",
      describe: (line) => `Weakened conjunction && to disjunction || on line ${line}.`,
    },
    {
      kind: "logical-operator",
      pattern: /(\s\|\|\s)/,
      replace: " && ",
      describe: (line) => `Tightened disjunction || to conjunction && on line ${line}.`,
    },
    {
      kind: "off-by-one-arithmetic",
      pattern: /(\s\+\s1\b)/,
      replace: " + 2",
      describe: (line) => `Shifted + 1 increment to + 2 on line ${line} (off-by-one).`,
    },
    {
      kind: "off-by-one-arithmetic",
      pattern: /(\s-\s1\b)/,
      replace: " - 2",
      describe: (line) => `Shifted - 1 decrement to - 2 on line ${line} (off-by-one).`,
    },
    {
      kind: "guard-inversion",
      pattern: /\bif\s*\(\s*!([A-Za-z_$][\w$.]*)\s*\)/,
      replace: "if ($1)",
      describe: (line) => `Inverted negated guard condition on line ${line}.`,
    },
  ];

  const mutations: SemanticMutation[] = [];
  for (let idx = minLine - 1; idx < maxLine && mutations.length < maxCandidates; idx++) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("*") ||
      trimmed.startsWith("/*") ||
      trimmed.startsWith("import ") ||
      trimmed.startsWith("export type ") ||
      trimmed.startsWith("type ") ||
      trimmed.startsWith("interface ") ||
      trimmed.includes("=>") && trimmed.startsWith("export type")
    ) {
      continue;
    }

    for (const rule of rules) {
      if (mutations.length >= maxCandidates) break;
      if (!rule.pattern.test(line)) continue;
      const mutatedLine = line.replace(rule.pattern, rule.replace);
      if (mutatedLine === line) continue;
      const nextLines = [...lines];
      nextLines[idx] = mutatedLine;
      mutations.push({
        kind: rule.kind,
        summary: rule.describe(idx + 1),
        lineNumber: idx + 1,
        mutatedContent: nextLines.join("\n"),
      });
      break; // at most 1 mutation per line to spread candidates across functions
    }
  }
  return mutations;
}

/**
 * Surgically erases a target function's body in `source`, replacing it with a
 * throwing stub so callers/types stay intact while tests fail loudly.
 */
export function buildReconstructionStub(
  source: string,
  targetSymbol?: string,
): { symbol: string; mutatedContent: string; summary: string } | null {
  const fns = extractTargetFunctions(source);
  if (fns.length === 0) return null;
  const chosen =
    (targetSymbol ? fns.find((f) => f.name === targetSymbol) : null) ??
    fns.find((f) => f.endLine - f.startLine >= 6) ??
    fns[0];

  const stubBody = `\n  // TODO(flight-sim): Reconstruct ${chosen.name} from first principles so the real test suite passes.\n  throw new Error("Flight Simulator: reconstruct ${chosen.name}()");\n`;
  const mutatedContent =
    source.slice(0, chosen.bodyStartOffset) + stubBody + source.slice(chosen.bodyEndOffset);

  return {
    symbol: chosen.name,
    mutatedContent,
    summary: `Erased load-bearing body of ${chosen.name}() (lines ${chosen.startLine}–${chosen.endLine}).`,
  };
}

/* ---------------- Ephemeral Git Worktree Lifecycle (Zero-Leak) ------------- */

function flightWorktreeRoot(flightId: string): string {
  return path.join(os.tmpdir(), "mellon-flights", flightId);
}

/**
 * Safely creates an ephemeral detached git worktree under os.tmpdir() and
 * symlinks top-level `node_modules` (when present) so local test suites execute
 * immediately without touching the user's checkout or running `pnpm install`.
 */
export async function createIsolatedWorktree(
  repoPath: string,
  flightId: string,
): Promise<string> {
  const resolvedRepo = fs.realpathSync(path.resolve(repoPath));
  if (!(await isGitRepository(resolvedRepo))) {
    throw new Error("Flight Simulator requires a git repository.");
  }
  const worktreePath = flightWorktreeRoot(flightId);
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  await runGit(resolvedRepo, ["worktree", "add", "--detach", worktreePath, "HEAD"]);

  // Symlink read-only dependency directory when present in repo root so Node/TS tests run fast.
  const repoNodeModules = path.join(resolvedRepo, "node_modules");
  const wtNodeModules = path.join(worktreePath, "node_modules");
  if (fs.existsSync(repoNodeModules) && !fs.existsSync(wtNodeModules)) {
    try {
      fs.symlinkSync(
        repoNodeModules,
        wtNodeModules,
        process.platform === "win32" ? "junction" : "dir",
      );
    } catch {
      // Best-effort; non-Node repos or restricted filesystems still work.
    }
  }
  return worktreePath;
}

/**
 * Cleanly destroys an ephemeral Flight Simulator worktree.
 * CRITICAL SAFETY INVARIANT: unlinks the `node_modules` symlink first (never
 * follows it into the user's real repository), then removes the worktree and prunes refs.
 */
export async function cleanupIsolatedWorktree(
  repoPath: string,
  worktreePath: string,
): Promise<void> {
  if (!worktreePath) return;
  const flightsBase = path.resolve(path.join(os.tmpdir(), "mellon-flights"));
  const resolvedWt = path.resolve(worktreePath);
  if (!resolvedWt.startsWith(flightsBase + path.sep)) {
    throw new Error("Refusing to clean up path outside mellon-flights temp directory.");
  }

  // Always unlink node_modules symlink BEFORE touching directory contents.
  const wtNodeModules = path.join(resolvedWt, "node_modules");
  try {
    const stat = fs.lstatSync(wtNodeModules, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      fs.unlinkSync(wtNodeModules);
    }
  } catch {
    // ignore
  }

  try {
    await runGit(repoPath, ["worktree", "remove", "--force", resolvedWt]);
  } catch {
    try {
      fs.rmSync(resolvedWt, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  try {
    await runGit(repoPath, ["worktree", "prune"]);
  } catch {
    // ignore
  }
}

/* ---------------- Repo Scanning & Git Diff Red-Team Support ---------------- */

const SOURCE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go)$/i;
const TEST_OR_SKIP_RE =
  /(^|\/)(tests?|__tests__|e2e|fixtures?|mocks?|dist|build|\.next|node_modules|scripts)(\/|$)|\.(test|spec|d)\./i;

export async function scanFlightCandidates(repoPath: string): Promise<{
  isGit: boolean;
  detectedTestCommand: string;
  candidates: FlightCandidateFile[];
  recentDiff: { label: string; hunks: DiffHunkSummary[] };
}> {
  const resolvedRepo = fs.realpathSync(path.resolve(repoPath));
  const isGit = await isGitRepository(resolvedRepo);
  const detectedTestCommand = detectTestCommand(resolvedRepo);
  if (!isGit) {
    return {
      isGit: false,
      detectedTestCommand,
      candidates: [],
      recentDiff: { label: "Not a git repository", hunks: [] },
    };
  }

  const trackedRaw = await runGit(resolvedRepo, ["ls-files"]);
  const candidates: FlightCandidateFile[] = [];

  for (const rel of trackedRaw.split("\n").map((s) => s.trim()).filter(Boolean)) {
    if (!SOURCE_EXT_RE.test(rel) || TEST_OR_SKIP_RE.test(rel)) continue;
    if (candidates.length >= 60) break;
    const full = path.join(resolvedRepo, rel);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile() || stat.size > 120_000 || stat.size < 40) continue;
      const src = fs.readFileSync(full, "utf8");
      const fns = extractTargetFunctions(src);
      if (fns.length === 0) continue;
      const ext = rel.split(".").pop()?.toLowerCase() ?? "ts";
      candidates.push({
        relativePath: rel,
        language: ext,
        lineCount: src.split("\n").length,
        functions: fns.slice(0, 12).map((f) => ({
          name: f.name,
          startLine: f.startLine,
          endLine: f.endLine,
        })),
      });
    } catch {
      // skip unreadable file
    }
  }

  // Read working-tree diff first; fall back to latest commit diff (HEAD~1..HEAD).
  let diffLabel = "Working tree diff";
  let diffText = "";
  try {
    diffText = await runGit(resolvedRepo, ["diff", "HEAD", "--unified=3"]);
    if (!diffText.trim()) {
      diffLabel = "Latest commit (HEAD~1..HEAD)";
      diffText = await runGit(resolvedRepo, ["diff", "HEAD~1..HEAD", "--unified=3"]);
    }
  } catch {
    diffText = "";
  }

  const hunks = parseGitDiffSummary(diffText);
  return {
    isGit: true,
    detectedTestCommand,
    candidates,
    recentDiff: { label: diffLabel, hunks },
  };
}

export function parseGitDiffSummary(diffText: string): DiffHunkSummary[] {
  if (!diffText.trim()) return [];
  const chunks = diffText.split(/^diff --git /m).slice(1);
  const hunks: DiffHunkSummary[] = [];

  for (const chunk of chunks.slice(0, 12)) {
    const headerLine = chunk.split("\n")[0] ?? "";
    const fileMatch = headerLine.match(/b\/(.+)$/);
    const file = fileMatch?.[1]?.trim() || "unknown";
    const lines = chunk.split("\n");
    let additions = 0;
    let deletions = 0;
    for (const l of lines) {
      if (l.startsWith("+") && !l.startsWith("+++")) additions += 1;
      else if (l.startsWith("-") && !l.startsWith("---")) deletions += 1;
    }
    hunks.push({
      file,
      additions,
      deletions,
      excerpt: `diff --git ${chunk}`.slice(0, 2200),
    });
  }
  return hunks;
}

/* --------------------- Flight Session Orchestration ------------------------ */

export async function startFlightSession(input: {
  projectPath: string;
  projectId?: string;
  mode: "sabotage" | "reconstruct";
  targetFile: string;
  targetSymbol?: string;
  testCommand?: string;
  conceptLabel?: string;
}): Promise<PublicFlightSession> {
  const resolvedRepo = fs.realpathSync(path.resolve(input.projectPath));
  const flightId = `flight-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const testCommand = input.testCommand?.trim() || detectTestCommand(resolvedRepo);
  const worktreePath = await createIsolatedWorktree(resolvedRepo, flightId);

  try {
    const targetFull = resolveWorktreeFile(worktreePath, input.targetFile);
    if (!fs.existsSync(targetFull)) {
      throw new Error(`Target file "${input.targetFile}" not found at HEAD.`);
    }
    const originalContent = fs.readFileSync(targetFull, "utf8");

    // Step 1: Verified Solvability Gate — baseline tests must pass BEFORE injecting a fault.
    const baseline = await runTestCommand(worktreePath, testCommand);
    if (!baseline.passed) {
      throw new Error(
        `Baseline test command failed before fault injection (exit ${baseline.exitCode}). Fix or narrow the test command first.\n\n${baseline.output.slice(-800)}`,
      );
    }

    let mutatedContent = "";
    let sabotageKind = "";
    let sabotageSummary = "";
    let targetSymbol = input.targetSymbol;
    let failingSymptom = "";

    if (input.mode === "reconstruct") {
      const stub = buildReconstructionStub(originalContent, input.targetSymbol);
      if (!stub) {
        throw new Error(`No extractable function found in ${input.targetFile} for reconstruction.`);
      }
      fs.writeFileSync(targetFull, stub.mutatedContent, "utf8");
      const probe = await runTestCommand(worktreePath, testCommand);
      if (probe.passed) {
        throw new Error(
          `Erasing ${stub.symbol}() did not fail "${testCommand}". Pick a function covered by your test command.`,
        );
      }
      mutatedContent = stub.mutatedContent;
      sabotageKind = "surgical-reconstruction";
      sabotageSummary = stub.summary;
      targetSymbol = stub.symbol;
      failingSymptom = probe.output;
    } else {
      const mutations = generateSemanticMutations(originalContent, input.targetSymbol, 10);
      if (mutations.length === 0) {
        throw new Error(`No safe semantic mutation candidates found in ${input.targetFile}.`);
      }

      let verified: { mutation: SemanticMutation; output: string } | null = null;
      for (const candidate of mutations) {
        fs.writeFileSync(targetFull, candidate.mutatedContent, "utf8");
        const probe = await runTestCommand(worktreePath, testCommand);
        if (!probe.passed) {
          verified = { mutation: candidate, output: probe.output };
          break;
        }
      }
      if (!verified) {
        throw new Error(
          `None of ${mutations.length} mutations in ${input.targetFile} failed "${testCommand}". Choose a file with stronger test coverage.`,
        );
      }
      mutatedContent = verified.mutation.mutatedContent;
      sabotageKind = verified.mutation.kind;
      sabotageSummary = verified.mutation.summary;
      failingSymptom = verified.output;
    }

    const derivedConcept =
      input.conceptLabel?.trim() ||
      (targetSymbol
        ? `${path.basename(input.targetFile)}: ${targetSymbol}`
        : path.basename(input.targetFile));

    const record: FlightSessionRecord = {
      id: flightId,
      projectPath: resolvedRepo,
      projectId: input.projectId,
      mode: input.mode,
      status: "active",
      worktreePath,
      targetFile: input.targetFile,
      targetSymbol,
      conceptLabel: derivedConcept,
      testCommand,
      sabotageKind,
      sabotageSummary,
      originalContent,
      mutatedContent,
      baselinePassed: true,
      failingSymptom,
      attempts: 0,
      createdAt: new Date().toISOString(),
    };
    saveFlightRecord(record);
    return toPublicFlightSession(record);
  } catch (err) {
    await cleanupIsolatedWorktree(resolvedRepo, worktreePath);
    throw err;
  }
}

export async function checkFlightRepair(input: {
  flightId: string;
  updatedContent: string;
  hypothesis?: string;
  confidence?: 1 | 2 | 3 | 4;
}): Promise<{
  session: PublicFlightSession;
  passed: boolean;
  output: string;
  durationMs: number;
}> {
  const record = getFlightRecord(input.flightId);
  if (!record) throw new Error("Flight session not found.");
  if (record.status !== "active") {
    return {
      session: toPublicFlightSession(record),
      passed: record.status === "passed",
      output: record.lastTestOutput ?? "",
      durationMs: record.lastDurationMs ?? 0,
    };
  }

  const targetFull = resolveWorktreeFile(record.worktreePath, record.targetFile);
  fs.writeFileSync(targetFull, input.updatedContent, "utf8");

  const run = await runTestCommand(record.worktreePath, record.testCommand);
  record.attempts += 1;
  if (input.hypothesis?.trim()) record.hypothesis = input.hypothesis.trim().slice(0, 1000);
  if (input.confidence) record.confidence = input.confidence;
  record.lastTestOutput = run.output;
  record.lastTestPassed = run.passed;
  record.lastDurationMs = run.durationMs;

  if (run.passed) {
    record.status = "passed";
    record.completedAt = new Date().toISOString();
    saveFlightRecord(record);
    await cleanupIsolatedWorktree(record.projectPath, record.worktreePath);
  } else {
    saveFlightRecord(record);
  }

  return {
    session: toPublicFlightSession(record),
    passed: run.passed,
    output: run.output,
    durationMs: run.durationMs,
  };
}

export async function abortFlightSession(input: {
  flightId: string;
  hypothesis?: string;
  confidence?: 1 | 2 | 3 | 4;
}): Promise<PublicFlightSession> {
  const record = getFlightRecord(input.flightId);
  if (!record) throw new Error("Flight session not found.");
  if (input.hypothesis?.trim()) record.hypothesis = input.hypothesis.trim().slice(0, 1000);
  if (input.confidence) record.confidence = input.confidence;
  if (record.status === "active") {
    record.status = "aborted";
    record.completedAt = new Date().toISOString();
    saveFlightRecord(record);
    await cleanupIsolatedWorktree(record.projectPath, record.worktreePath);
  }
  return toPublicFlightSession(record);
}
