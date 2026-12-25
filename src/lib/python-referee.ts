import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { RefereeCheckResult } from "@/lib/interactive-labs";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 10_000;
const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_CODE_CHARS = 32_000;

export interface PythonRefereeResult {
  ok: boolean;
  results: RefereeCheckResult[];
  error?: string;
  stdout?: string;
  durationMs: number;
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
    learner_path, harness_path, result_path, cpu_secs_str = sys.argv[1:5]
    if resource is not None:
        try:
            cpu_secs = max(1, int(cpu_secs_str))
            resource.setrlimit(resource.RLIMIT_CPU, (cpu_secs, cpu_secs))
        except Exception:
            pass
        try:
            resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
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

    with open(result_path, "w", encoding="utf-8") as f:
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

function parseResultFile(resultPath: string, durationMs: number): PythonRefereeResult | null {
  if (!fs.existsSync(resultPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(resultPath, "utf8")) as {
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

export async function runPythonReferee(options: {
  learnerCode: string;
  harnessCode: string;
  timeoutMs?: number;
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
  const learnerPath = path.join(tmpDir, "learner.py");
  const harnessPath = path.join(tmpDir, "harness.py");
  const runnerPath = path.join(tmpDir, "runner.py");
  const resultPath = path.join(tmpDir, "result.json");

  try {
    fs.writeFileSync(learnerPath, options.learnerCode, "utf8");
    fs.writeFileSync(harnessPath, options.harnessCode, "utf8");
    fs.writeFileSync(runnerPath, PYTHON_RUNNER_SCRIPT, "utf8");

    const env = buildIsolatedEnv(tmpDir);
    let lastMissing = false;

    for (const candidate of candidatePythonCommands()) {
      try {
        await execFileAsync(
          candidate.cmd,
          [...candidate.prefixArgs, "-I", "-B", runnerPath, learnerPath, harnessPath, resultPath, String(cpuSecs)],
          {
            cwd: tmpDir,
            env,
            timeout: timeoutMs,
            killSignal: "SIGKILL",
            maxBuffer: MAX_BUFFER_BYTES,
          },
        );
        const durationMs = Date.now() - startedAt;
        const parsed = parseResultFile(resultPath, durationMs);
        if (parsed) return parsed;
        return {
          ok: false,
          results: [],
          error: "Python referee exited without returning results.",
          durationMs,
        };
      } catch (err) {
        const execErr = err as NodeJS.ErrnoException & {
          killed?: boolean;
          signal?: string | null;
          stderr?: string;
          stdout?: string;
        };
        if (execErr.code === "ENOENT") {
          lastMissing = true;
          continue;
        }
        const durationMs = Date.now() - startedAt;
        const parsed = parseResultFile(resultPath, durationMs);
        if (parsed) return parsed;

        if (execErr.killed || execErr.signal === "SIGKILL" || execErr.signal === "SIGTERM" || execErr.signal === "SIGXCPU") {
          const secs = (timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1);
          return {
            ok: false,
            results: [],
            error: `Execution timed out after ${secs} seconds (possible infinite loop or excessive CPU).`,
            durationMs,
          };
        }

        const detail = (execErr.stderr || execErr.stdout || execErr.message || "Python referee failed.").trim();
        return {
          ok: false,
          results: [],
          error: detail.slice(0, 1000),
          durationMs,
        };
      }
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
  }
}
