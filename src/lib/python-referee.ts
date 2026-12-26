import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RefereeCheckResult } from "@/lib/interactive-labs";

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 10_000;
const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_CODE_CHARS = 32_000;
const MEMORY_LIMIT_BYTES = 512 * 1024 * 1024;
const MAX_PROCS_LIMIT = 32;

export interface PythonRefereeResult {
  ok: boolean;
  results: RefereeCheckResult[];
  error?: string;
  stdout?: string;
  durationMs: number;
  pythonBin?: string;
}

export interface ProjectPythonVenv {
  id: string;
  label: string;
  venvDir: string;
  pythonBin: string;
}

const VENV_DIR_CANDIDATES = [".venv", "venv", ".env", "env"] as const;

/**
 * Discovers Python virtual environments inside a validated project directory.
 * Only inspects top-level standard venv directory names inside `projectRoot`.
 */
export function discoverProjectPythonVenvs(projectRoot: string): ProjectPythonVenv[] {
  const results: ProjectPythonVenv[] = [];
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(path.resolve(projectRoot));
  } catch {
    return results;
  }

  for (const name of VENV_DIR_CANDIDATES) {
    const dir = path.join(realRoot, name);
    if (!fs.existsSync(dir)) continue;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(dir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    // Ensure pyvenv.cfg exists so we only treat real Python virtualenvs as selectable runtimes.
    if (!fs.existsSync(path.join(dir, "pyvenv.cfg"))) continue;
    const binCandidates =
      process.platform === "win32"
        ? [path.join(dir, "Scripts", "python.exe")]
        : [path.join(dir, "bin", "python3"), path.join(dir, "bin", "python")];
    const pythonBin = binCandidates.find((candidate) => fs.existsSync(candidate));
    if (!pythonBin) continue;
    results.push({
      id: name,
      label: `${name} (${path.basename(realRoot)})`,
      venvDir: dir,
      pythonBin,
    });
  }
  return results;
}

const PYTHON_RUNNER_SCRIPT = `import contextlib
import io
import json
import sys
import traceback

try:
    import resource
except ImportError:
    resource = None

MAX_OUTPUT_CHARS = 4000


def _truncate(text, limit=MAX_OUTPUT_CHARS):
    if len(text) <= limit:
        return text
    return text[:limit] + "\\n... (output truncated)"


def _format_exception(exc):
    if isinstance(exc, SyntaxError):
        filename = exc.filename or "<code>"
        lineno = f" (line {exc.lineno})" if exc.lineno else ""
        msg = exc.msg or str(exc)
        return f"{type(exc).__name__}{lineno} in {filename}: {msg}"
    tb = traceback.extract_tb(exc.__traceback__)
    relevant = [f for f in tb if f.filename in ("<learner>", "<harness>")]
    if relevant:
        last = relevant[-1]
        lineno = last.lineno - 1 if (last.filename == "<harness>" and last.name == "__mellon_harness__") else last.lineno
        fn_part = "" if last.name in ("<module>", "__mellon_harness__") else f" in {last.name}"
        return f"{type(exc).__name__} (line {lineno}{fn_part}, {last.filename}): {exc}"
    return f"{type(exc).__name__}: {exc}"


def _normalize_results(raw):
    if not isinstance(raw, list):
        return None, "Referee harness must set results = [...] or return a list of { name, passed, detail } dicts."
    out = []
    for i, item in enumerate(raw):
        if isinstance(item, dict):
            name = item.get("name")
            detail = item.get("detail", "")
            out.append({
                "name": name if isinstance(name, str) and name else f"Invariant #{i + 1}",
                "passed": bool(item.get("passed")),
                "detail": detail if isinstance(detail, str) else str(detail),
            })
        else:
            out.append({
                "name": f"Invariant #{i + 1}",
                "passed": bool(item),
                "detail": str(item),
            })
    return out, None


def _compile_harness(harness_code):
    try:
        return ("module", compile(harness_code, "<harness>", "exec"))
    except SyntaxError as exc:
        if "'return' outside function" in (exc.msg or ""):
            indented = "\\n".join(
                ("    " + line if line.strip() else "")
                for line in harness_code.splitlines()
            )
            wrapped = "def __mellon_harness__():\\n" + (indented or "    return []") + "\\n"
            return ("function", compile(wrapped, "<harness>", "exec"))
        raise


def main():
    learner_path, harness_path, result_target, cpu_secs_str, mem_bytes_str, max_procs_str = sys.argv[1:7]
    if resource is not None:
        cpu_secs = max(1, int(cpu_secs_str))
        mem_bytes = max(64 * 1024 * 1024, int(mem_bytes_str))
        max_procs = max(1, int(max_procs_str))
        for lim_name, vals in (
            ("RLIMIT_CPU", (cpu_secs, cpu_secs)),
            ("RLIMIT_FSIZE", (1024 * 1024, 1024 * 1024)),
            ("RLIMIT_AS", (mem_bytes, mem_bytes)),
            ("RLIMIT_NPROC", (max_procs, max_procs)),
        ):
            lim = getattr(resource, lim_name, None)
            if lim is None:
                continue
            try:
                soft, hard = resource.getrlimit(lim)
                target_soft = vals[0] if hard == resource.RLIM_INFINITY else min(vals[0], hard)
                target_hard = vals[1] if hard == resource.RLIM_INFINITY else min(vals[1], hard)
                resource.setrlimit(lim, (target_soft, target_hard))
            except Exception:
                pass

    with open(learner_path, "r", encoding="utf-8") as f:
        learner_code = f.read()
    with open(harness_path, "r", encoding="utf-8") as f:
        harness_code = f.read()

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    ns = {"__name__": "__main__", "__builtins__": __builtins__}
    unset = object()

    payload = {"ok": False, "results": [], "error": "Unknown execution error."}

    try:
        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            compiled_learner = compile(learner_code, "<learner>", "exec")
            exec(compiled_learner, ns, ns)

            learner_results = ns.get("results", unset)
            mode, compiled_harness = _compile_harness(harness_code)
            try:
                if mode == "function":
                    exec(compiled_harness, ns, ns)
                    raw_output = ns["__mellon_harness__"]()
                else:
                    exec(compiled_harness, ns, ns)
                    after_results = ns.get("results", unset)
                    if after_results is not learner_results and isinstance(after_results, list):
                        raw_output = after_results
                    elif callable(ns.get("run_tests")):
                        raw_output = ns["run_tests"]()
                    elif callable(ns.get("run_harness")):
                        raw_output = ns["run_harness"]()
                    else:
                        raw_output = [{
                            "name": "All assertions passed",
                            "passed": True,
                            "detail": "Harness completed without assertion errors.",
                        }]
            except AssertionError as exc:
                after_results = ns.get("results", unset)
                partial = list(after_results) if (after_results is not learner_results and isinstance(after_results, list)) else []
                raw_output = partial + [{
                    "name": "Assertion failed",
                    "passed": False,
                    "detail": _format_exception(exc),
                }]

        normalized, err = _normalize_results(raw_output)
        if err:
            payload = {"ok": False, "results": [], "error": err}
        else:
            payload = {"ok": True, "results": normalized}
    except SystemExit as exc:
        payload = {"ok": False, "results": [], "error": f"Submission exited early (SystemExit: {exc.code})."}
    except BaseException as exc:
        payload = {"ok": False, "results": [], "error": _format_exception(exc)}

    combined_out = stdout_buf.getvalue()
    err_out = stderr_buf.getvalue()
    if err_out:
        combined_out = combined_out + ("\\n" if combined_out else "") + err_out
    if combined_out:
        payload["stdout"] = _truncate(combined_out)

    if result_target == "__fd3__":
        import os as _os
        with _os.fdopen(3, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
    else:
        with open(result_target, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
`;

function candidatePythonCommands(): Array<{ cmd: string; prefixArgs: string[] }> {
  const override = process.env.MELLON_PYTHON_BIN?.trim();
  if (override) {
    return [{ cmd: override, prefixArgs: [] }];
  }
  if (process.platform === "win32") {
    return [
      { cmd: "python", prefixArgs: [] },
      { cmd: "py", prefixArgs: ["-3"] },
      { cmd: "python3", prefixArgs: [] },
    ];
  }
  return [
    { cmd: "python3", prefixArgs: [] },
    { cmd: "python", prefixArgs: [] },
  ];
}

function buildIsolatedEnv(tmpDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? "",
    HOME: tmpDir,
    TMPDIR: tmpDir,
    TEMP: tmpDir,
    TMP: tmpDir,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONNOUSERSITE: "1",
    PYTHONUTF8: "1",
    LC_ALL: "C.UTF-8",
  };
  if (process.platform === "win32" && process.env.SystemRoot) {
    env.SystemRoot = process.env.SystemRoot;
  }
  return env;
}

function parseResultPayload(rawText: string, durationMs: number): PythonRefereeResult | null {
  if (!rawText.trim()) return null;
  try {
    const raw = JSON.parse(rawText) as {
      ok?: unknown;
      results?: unknown;
      error?: unknown;
      stdout?: unknown;
    };
    const results: RefereeCheckResult[] = Array.isArray(raw.results)
      ? raw.results.map((item, idx) => {
          const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
          return {
            name: typeof rec.name === "string" && rec.name ? rec.name : `Invariant #${idx + 1}`,
            passed: Boolean(rec.passed),
            detail: typeof rec.detail === "string" ? rec.detail : String(rec.detail ?? ""),
          };
        })
      : [];
    return {
      ok: Boolean(raw.ok),
      results,
      error: typeof raw.error === "string" && raw.error ? raw.error : undefined,
      stdout: typeof raw.stdout === "string" && raw.stdout ? raw.stdout : undefined,
      durationMs,
    };
  } catch {
    return null;
  }
}

function parseResultFile(resultPath: string, durationMs: number): PythonRefereeResult | null {
  if (!fs.existsSync(resultPath)) return null;
  try {
    return parseResultPayload(fs.readFileSync(resultPath, "utf8"), durationMs);
  } catch {
    return null;
  }
}

function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGKILL");
      return;
    } catch {
      // Fall back to direct kill if process group no longer exists.
    }
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Already exited.
  }
}

function runPythonProcess(options: {
  cmd: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  useResultPipe: boolean;
}): Promise<{
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  pipeOut: string;
  spawnError?: NodeJS.ErrnoException;
}> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let pipeOut = "";
    let timedOut = false;
    let settled = false;

    const child = spawn(options.cmd, options.args, {
      cwd: options.cwd,
      env: options.env,
      detached: process.platform !== "win32",
      stdio: options.useResultPipe ? ["ignore", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child.pid);
    }, options.timeoutMs);

    const appendLimited = (current: string, chunk: Buffer): string => {
      if (current.length >= MAX_BUFFER_BYTES) return current;
      return current + chunk.toString("utf8").slice(0, MAX_BUFFER_BYTES - current.length);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = appendLimited(stdout, chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = appendLimited(stderr, chunk);
    });
    if (options.useResultPipe) {
      const resultStream = child.stdio[3];
      if (resultStream && "on" in resultStream) {
        resultStream.on("data", (chunk: Buffer) => {
          pipeOut = appendLimited(pipeOut, chunk);
        });
      }
    }

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: null, signal: null, timedOut, stdout, stderr, pipeOut, spawnError: err });
    });

    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Reap any lingering descendant processes in the detached process group.
      if (process.platform !== "win32" && child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // No remaining descendants.
        }
      }
      resolve({ code, signal, timedOut, stdout, stderr, pipeOut });
    });
  });
}

export async function runPythonReferee(options: {
  learnerCode: string;
  harnessCode: string;
  timeoutMs?: number;
  /** Optional validated interpreter path (e.g. from `discoverProjectPythonVenvs`). */
  pythonBin?: string;
}): Promise<PythonRefereeResult> {
  const startedAt = Date.now();
  if (options.learnerCode.length > MAX_CODE_CHARS || options.harnessCode.length > MAX_CODE_CHARS) {
    return {
      ok: false,
      results: [],
      error: `Code exceeds the ${MAX_CODE_CHARS} character limit.`,
      durationMs: Date.now() - startedAt,
    };
  }

  const timeoutMs = Math.min(
    MAX_TIMEOUT_MS,
    Math.max(MIN_TIMEOUT_MS, Math.round(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)),
  );
  const cpuSecs = Math.max(1, Math.ceil(timeoutMs / 1000) + 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-py-lab-"));
  const resultDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-py-res-"));
  const learnerPath = path.join(tmpDir, "learner.py");
  const harnessPath = path.join(tmpDir, "harness.py");
  const runnerPath = path.join(resultDir, "runner.py");
  const resultPath = path.join(resultDir, `${crypto.randomUUID()}.json`);
  const useResultPipe = process.platform !== "win32";
  const resultTarget = useResultPipe ? "__fd3__" : resultPath;

  try {
    fs.writeFileSync(learnerPath, options.learnerCode, "utf8");
    fs.writeFileSync(harnessPath, options.harnessCode, "utf8");
    fs.writeFileSync(runnerPath, PYTHON_RUNNER_SCRIPT, "utf8");

    const env = buildIsolatedEnv(tmpDir);
    let lastMissing = false;
    const isCustomVenv = Boolean(options.pythonBin);
    const candidates = options.pythonBin
      ? [{ cmd: options.pythonBin, prefixArgs: [] as string[] }]
      : candidatePythonCommands();
    // When running inside a project virtualenv, use `-E -s -B` instead of `-I`
    // so the venv's own site-packages stay importable while blocking user-site and env injection.
    const isolationFlags = isCustomVenv ? ["-E", "-s", "-B"] : ["-I", "-B"];

    for (const candidate of candidates) {
      const proc = await runPythonProcess({
        cmd: candidate.cmd,
        args: [
          ...candidate.prefixArgs,
          ...isolationFlags,
          runnerPath,
          learnerPath,
          harnessPath,
          resultTarget,
          String(cpuSecs),
          String(MEMORY_LIMIT_BYTES),
          String(MAX_PROCS_LIMIT),
        ],
        cwd: tmpDir,
        env,
        timeoutMs,
        useResultPipe,
      });

      if (proc.spawnError) {
        if (proc.spawnError.code === "ENOENT") {
          lastMissing = true;
          continue;
        }
        return {
          ok: false,
          results: [],
          error: (proc.spawnError.message || "Python referee failed.").slice(0, 1000),
          durationMs: Date.now() - startedAt,
        };
      }

      const durationMs = Date.now() - startedAt;
      const parsed = useResultPipe
        ? parseResultPayload(proc.pipeOut, durationMs)
        : parseResultFile(resultPath, durationMs);

      if (proc.code === 0 && !proc.timedOut) {
        if (parsed) return parsed;
        return {
          ok: false,
          results: [],
          error: "Python referee exited without returning results.",
          durationMs,
        };
      }

      if (parsed) return parsed;

      if (proc.timedOut || proc.signal === "SIGKILL" || proc.signal === "SIGTERM" || proc.signal === "SIGXCPU") {
        const secs = (timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1);
        return {
          ok: false,
          results: [],
          error: `Execution timed out after ${secs} seconds (possible infinite loop or excessive CPU).`,
          durationMs,
        };
      }

      const detail = (proc.stderr || proc.stdout || `Python referee exited with code ${proc.code ?? "unknown"}.`).trim();
      return {
        ok: false,
        results: [],
        error: detail.slice(0, 1000),
        durationMs,
      };
    }

    return {
      ok: false,
      results: [],
      error: lastMissing
        ? "Python 3 interpreter not found on PATH. Install python3 (or set MELLON_PYTHON_BIN) to run Python labs."
        : "Unable to launch Python 3 interpreter.",
      durationMs: Date.now() - startedAt,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(resultDir, { recursive: true, force: true });
  }
}
