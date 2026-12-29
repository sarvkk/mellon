import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ACP_AGENT_IDS, ACP_AGENTS, acpInstallHint, type AcpAgentId, type AcpBinaryStatus } from "./protocol";
import {
  clearGrokProbeCache,
  grokProbeRevision,
  probeGrokSdkBinaryStatus,
} from "./grok-sdk-runtime";
import { getAcpAgentConfig } from "./registry";
import {
  buildWslCommandPrefix,
  getWslTarget,
  type WslTarget,
} from "./wsl";
import { isHttpAgentId } from "@/lib/llm/providers";

const execFileAsync = promisify(execFile);

function expandHome(input: string): string {
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

function listDirSafe(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function t3ToolBinCandidates(toolDir: string, binName: string): string[] {
  const root = path.join(os.homedir(), ".t3", "tools", toolDir);
  return listDirSafe(root)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .flatMap((version) => [
      path.join(root, version, "npm", "bin", binName),
      path.join(root, version, binName),
    ])
    .filter((candidate) => fs.existsSync(candidate));
}

export function t3CopilotCandidates(): string[] {
  return t3ToolBinCandidates("github-copilot-cli", "copilot");
}

export function t3AntigravityCandidates(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  homeDir: string = os.homedir(),
): string[] {
  const base = path.join(homeDir, ".t3", "tools", "antigravity-acp");
  const targetDir = `${platform}-${arch}`;
  const samePlatformPrefix = `${platform}-`;
  const platformDirs = [
    targetDir,
    ...listDirSafe(base).filter((d) => d !== targetDir && d.startsWith(samePlatformPrefix)),
  ];
  const binName = platform === "win32" ? "antigravity.exe" : "antigravity";
  const candidates: string[] = [];

  for (const platformDir of platformDirs) {
    const root = path.join(base, platformDir);
    const versionsDir = path.join(root, "versions");
    try {
      const active = JSON.parse(fs.readFileSync(path.join(root, "active.json"), "utf8")) as {
        releaseId?: string;
      };
      if (active.releaseId) {
        candidates.push(path.join(versionsDir, active.releaseId, binName));
      }
    } catch {
      // ignore
    }
    for (const version of listDirSafe(versionsDir)) {
      candidates.push(path.join(versionsDir, version, binName));
    }
  }

  return candidates.filter(
    (candidate, index, arr) => arr.indexOf(candidate) === index && fs.existsSync(candidate),
  );
}

function binaryCandidates(agentId: AcpAgentId): string[] {
  const cfg = getAcpAgentConfig(agentId);
  const baseCommand = ACP_AGENTS[agentId].command;
  const configuredCommand = cfg.command && cfg.command !== baseCommand ? cfg.command : undefined;
  const envOverride = process.env[ACP_AGENTS[agentId].envVar];

  if (agentId === "copilot") {
    // Prefer T3 Code's managed Copilot CLI before system PATH stubs (e.g. /usr/bin/copilot installer wrapper).
    return [
      ...(configuredCommand ? [configuredCommand] : []),
      ...(envOverride ? [envOverride] : []),
      ...t3CopilotCandidates(),
      expandHome("~/.local/bin/copilot"),
      cfg.command,
    ].filter((candidate, index, arr) => candidate && arr.indexOf(candidate) === index);
  }

  if (agentId === "claude") {
    return [
      ...(configuredCommand ? [configuredCommand] : []),
      ...(envOverride ? [envOverride] : []),
      ...t3ToolBinCandidates("claude-acp", "claude-agent-acp"),
      expandHome("~/.local/bin/claude-agent-acp"),
      cfg.command,
    ].filter((candidate, index, arr) => candidate && arr.indexOf(candidate) === index);
  }

  if (agentId === "codex") {
    return [
      ...(configuredCommand ? [configuredCommand] : []),
      ...(envOverride ? [envOverride] : []),
      ...t3ToolBinCandidates("codex-acp", "codex-acp"),
      expandHome("~/.local/bin/codex-acp"),
      cfg.command,
    ].filter((candidate, index, arr) => candidate && arr.indexOf(candidate) === index);
  }

  const fallbackPaths =
    agentId === "agy"
      ? ["~/local/bin/agy", "~/.local/bin/agy", ...t3AntigravityCandidates()]
      : ["~/.opencode/bin/opencode"];

  return [
    ...(configuredCommand ? [configuredCommand] : []),
    ...(envOverride ? [envOverride] : []),
    ...fallbackPaths.map(expandHome),
    cfg.command,
  ].filter((candidate, index, arr) => candidate && arr.indexOf(candidate) === index);
}

function isExecutableFile(
  candidate: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    if (platform !== "win32") {
      fs.accessSync(candidate, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export function splitPathEnv(value: string, platform = process.platform): string[] {
  if (platform !== "win32") return value.split(":").filter(Boolean);
  // Semicolons inside quoted Windows directory names are literal.
  const dirs: string[] = [];
  let quoted = false;
  let dir = "";
  for (const char of value) {
    if (char === '"') quoted = !quoted;
    else if (char === ";" && !quoted) {
      if (dir.trim()) dirs.push(dir.trim());
      dir = "";
    } else dir += char;
  }
  if (dir.trim()) dirs.push(dir.trim());
  return dirs;
}

function windowsCandidates(command: string, pathExt?: string): string[] {
  const defaults = ".COM;.EXE;.BAT;.CMD";
  const extensions = (pathExt || defaults).toLowerCase().split(";").map(ext => ext.trim()).filter(Boolean);
  const suffix = path.win32.extname(command).toLowerCase();
  if (extensions.includes(suffix) || defaults.toLowerCase().split(";").includes(suffix)) {
    return [command];
  }
  // Prefer Windows wrappers over extensionless POSIX shims in the same directory.
  return extensions.map(ext => command + ext);
}

export async function resolveOnPath(
  command: string,
  { platform = process.platform, env = process.env }: {
    platform?: NodeJS.Platform;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<string | undefined> {
  const windows = platform === "win32";
  const name = windows ? command.trim().replace(/^"(.*)"$/, "$1") : command;
  if (!name) return undefined;
  const names = windows ? windowsCandidates(name, env.PATHEXT) : [name];
  const exists = (candidate: string) => isExecutableFile(candidate, platform);
  if (name.includes("/") || name.includes("\\")) {
    return names.find(exists) ?? (exists(name) ? name : undefined);
  }
  const dirs = splitPathEnv(env.PATH ?? (windows ? env.Path : "") ?? "", platform);
  if (platform === "darwin") {
    for (const extra of ["/opt/homebrew/bin", "/usr/local/bin", expandHome("~/.local/bin")]) {
      if (!dirs.includes(extra)) dirs.push(extra);
    }
  }
  for (const dir of dirs) {
    for (const file of names) {
      const candidate = path.join(dir, file);
      if (exists(candidate)) return candidate;
    }
  }
  return undefined;
}

async function probeVersion(bin: string): Promise<string | undefined> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, ["--version"], {
      timeout: 5000,
      windowsHide: true,
    });
    const output = `${stdout}\n${stderr}`.trim();
    if (
      /was not found|not found on PATH|command not found|Install GitHub Copilot CLI\?/i.test(
        output,
      )
    ) {
      return undefined;
    }
    const match = output.match(/\d+\.\d+(?:\.\d+)?/);
    if (match) return match[0];
    return output.split(/\r?\n/)[0]?.slice(0, 60) || "ready";
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
    if (e.code === "ENOENT" || e.code === "EACCES" || e.code === "ENOEXEC") {
      return undefined;
    }
    const output = `${e.stdout ?? ""}\n${e.stderr ?? ""}`.trim();
    if (/was not found|not found on PATH|command not found|Install GitHub Copilot CLI\?/i.test(output)) {
      return undefined;
    }
    // Some ACP adapters (like claude-agent-acp) don't implement --version and exit non-zero;
    // if the file exists, is executable, and ran without ENOENT/EACCES/not-found, treat as installed.
    return isExecutableFile(bin) ? "acp" : undefined;
  }
}

function parseVersionOutput(output: string): string | undefined {
  if (
    /was not found|not found on PATH|command not found|Install GitHub Copilot CLI\?/i.test(
      output,
    )
  ) {
    return undefined;
  }
  const match = output.match(/\d+\.\d+(?:\.\d+)?/);
  if (match) return match[0];
  return output.split(/\r?\n/)[0]?.slice(0, 60) || undefined;
}

async function probeWslAgent(
  target: WslTarget,
  command: string,
): Promise<ResolvedAcpBinary | null> {
  const prefixArgs = buildWslCommandPrefix(target, command);
  try {
    const { stdout, stderr } = await execFileAsync(
      target.wslBin,
      [...prefixArgs, "--version"],
      { timeout: 5000, windowsHide: true },
    );
    const output = `${stdout}\n${stderr}`.trim();
    const version = parseVersionOutput(output) ?? "wsl";
    return {
      bin: target.wslBin,
      path: `${target.distro ?? "default-wsl"}:${command}`,
      version,
      installed: true,
      prefixArgs,
    };
  } catch {
    return null;
  }
}

export interface ResolvedAcpBinary {
  bin: string;
  path?: string;
  version?: string;
  installed: boolean;
  /** Extra args prepended before the runtime's configured args (e.g. WSL `-d Distro -- cmd`). */
  prefixArgs?: string[];
}

interface BinaryCacheEntry {
  at: number;
  value: ResolvedAcpBinary;
  revision?: string;
}

const binaryCache = new Map<AcpAgentId, BinaryCacheEntry>();
const inFlightProbes = new Map<
  AcpAgentId,
  { promise: Promise<ResolvedAcpBinary>; revision?: string }
>();
const codexDirectCache = new Map<string, { at: number; value: ResolvedAcpBinary | undefined }>();
const codexDirectInFlight = new Map<string, Promise<ResolvedAcpBinary | undefined>>();
const CACHE_TTL_MS = 30_000;
const LOCAL_HTTP_CACHE_TTL_MS = 15_000;

async function probeLocalHttpEndpoint(): Promise<ResolvedAcpBinary> {
  const host = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const llamaHost = (process.env.LLAMA_CPP_URL || "http://127.0.0.1:8080/v1").replace(/\/+$/, "");

  const tryUrl = async (url: string, label: string, displayPath: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 350);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (res.ok) {
        return { bin: displayPath, path: displayPath, version: label, installed: true };
      }
    } catch {
      // not running
    } finally {
      clearTimeout(timer);
    }
    return null;
  };

  const [ollama, llama] = await Promise.all([
    tryUrl(`${host}/api/tags`, "ollama", host),
    tryUrl(`${llamaHost}/models`, "llama.cpp", llamaHost),
  ]);

  if (ollama) return ollama;
  if (llama) return llama;

  return { bin: host, path: host, version: "configure", installed: false };
}

export async function resolveAcpBinary(
  agentId: AcpAgentId,
  useCache = true,
): Promise<ResolvedAcpBinary> {
  if (isHttpAgentId(agentId)) {
    if (agentId === "local") {
      const cached = binaryCache.get("local");
      if (useCache && cached && Date.now() - cached.at < LOCAL_HTTP_CACHE_TTL_MS) {
        return cached.value;
      }
      const existing = inFlightProbes.get("local");
      if (existing) return existing.promise;
      const promise = probeLocalHttpEndpoint()
        .then((value) => {
          binaryCache.set("local", { at: Date.now(), value });
          return value;
        })
        .finally(() => {
          if (inFlightProbes.get("local")?.promise === promise) inFlightProbes.delete("local");
        });
      inFlightProbes.set("local", { promise });
      return promise;
    }
    const hasEnvKey = Boolean(
      process.env.OPENROUTER_API_KEY ||
        process.env.OPENAI_API_KEY ||
        process.env.ANTHROPIC_API_KEY ||
        process.env.MELLON_API_KEY,
    );
    return {
      bin: ACP_AGENTS.api.command,
      path: ACP_AGENTS.api.command,
      version: hasEnvKey ? "env key" : "custom",
      installed: true,
    };
  }

  if (agentId === "grok") {
    const revision = grokProbeRevision();
    const cached = binaryCache.get("grok");
    if (
      useCache &&
      cached &&
      cached.revision === revision &&
      Date.now() - cached.at < CACHE_TTL_MS
    ) {
      return cached.value;
    }
    const existing = useCache ? inFlightProbes.get("grok") : undefined;
    if (existing?.revision === revision) return existing.promise;
    const promise = probeGrokSdkBinaryStatus()
      .then((value) => {
        binaryCache.set("grok", { at: Date.now(), value, revision });
        return value;
      })
      .finally(() => {
        if (inFlightProbes.get("grok")?.promise === promise) inFlightProbes.delete("grok");
      });
    inFlightProbes.set("grok", { promise, revision });
    return promise;
  }

  const cached = binaryCache.get(agentId);
  if (useCache && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const existing = useCache ? inFlightProbes.get(agentId) : undefined;
  if (existing) return existing.promise;

  const probePromise = (async (): Promise<ResolvedAcpBinary> => {
    const cfg = getAcpAgentConfig(agentId);
    const wslTarget = getWslTarget();
    if (wslTarget) {
      const wslResolved =
        (await probeWslAgent(wslTarget, cfg.command)) ??
        (cfg.command !== ACP_AGENTS[agentId].command
          ? await probeWslAgent(wslTarget, ACP_AGENTS[agentId].command)
          : null);
      const value = wslResolved ?? {
        bin: wslTarget.wslBin,
        path: `${wslTarget.distro ?? "default-wsl"}:${cfg.command}`,
        installed: false,
        prefixArgs: buildWslCommandPrefix(wslTarget, cfg.command),
      };
      binaryCache.set(agentId, { at: Date.now(), value });
      return value;
    }

    let resolved: ResolvedAcpBinary = {
      bin: cfg.command,
      installed: false,
    };
    for (const candidate of binaryCandidates(agentId)) {
      const resolvedPath = await resolveOnPath(candidate);
      if (!resolvedPath) continue;
      const version = await probeVersion(resolvedPath);
      if (!version) continue;
      resolved = { bin: resolvedPath, path: resolvedPath, version, installed: true };
      break;
    }

    binaryCache.set(agentId, { at: Date.now(), value: resolved });
    return resolved;
  })().finally(() => {
    if (inFlightProbes.get(agentId)?.promise === probePromise) {
      inFlightProbes.delete(agentId);
    }
  });

  inFlightProbes.set(agentId, { promise: probePromise });
  return probePromise;
}

export function clearAcpBinaryCache(agentId?: AcpAgentId): void {
  if (agentId) {
    binaryCache.delete(agentId);
    if (agentId === "codex") {
      codexDirectCache.clear();
      codexDirectInFlight.clear();
    }
    if (agentId === "grok") clearGrokProbeCache();
    return;
  }
  binaryCache.clear();
  codexDirectCache.clear();
  codexDirectInFlight.clear();
  clearGrokProbeCache();
}

function codexDirectCacheKey(): string {
  const wsl = getWslTarget();
  return JSON.stringify([
    process.platform,
    process.env.CODEX_PATH ?? "",
    process.env.PATH ?? "",
    process.env.Path ?? "",
    process.env.PATHEXT ?? "",
    process.env.MELLON_CODEX_TRANSPORT ?? "",
    process.env.MELLON_USE_WSL ?? "",
    process.env.MELLON_WSL_DISTRO ?? "",
    process.env.MELLON_WSL_BIN ?? "",
    wsl?.distro ?? "",
    wsl?.wslBin ?? "",
  ]);
}

export async function resolveCodexBinary(
  useCache = true,
): Promise<ResolvedAcpBinary | undefined> {
  if (getWslTarget() || process.env.MELLON_CODEX_TRANSPORT === "acp") return;
  const key = codexDirectCacheKey();
  const cached = codexDirectCache.get(key);
  if (useCache && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const existing = useCache ? codexDirectInFlight.get(key) : undefined;
  if (existing) return existing;
  const promise = (async (): Promise<ResolvedAcpBinary | undefined> => {
    for (const candidate of [process.env.CODEX_PATH, "~/.local/bin/codex",
      "~/.codex/packages/standalone/current/bin/codex", "codex"]) {
      if (!candidate) continue;
      const bin = await resolveOnPath(expandHome(candidate));
      if (!bin) continue;
      const version = await probeVersion(bin);
      if (version && /^\d+\.\d+/.test(version)) return {bin,path:bin,version,installed:true};
    }
  })()
    .then((value) => {
      codexDirectCache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      if (codexDirectInFlight.get(key) === promise) codexDirectInFlight.delete(key);
    });
  codexDirectInFlight.set(key, promise);
  return promise;
}

export async function detectInstalledAcpAgents(options?: {
  refresh?: boolean;
}): Promise<AcpBinaryStatus[]> {
  const useCache = options?.refresh !== true;
  if (!useCache) clearGrokProbeCache();
  return Promise.all(
    ACP_AGENT_IDS.map(async (id) => {
      const direct = id === "codex" ? await resolveCodexBinary(useCache) : undefined;
      const resolved = direct ?? await resolveAcpBinary(id, useCache);
      return {
        id,
        command: direct ? "codex" : isHttpAgentId(id) ? ACP_AGENTS[id].command : getAcpAgentConfig(id).command,
        installed: resolved.installed,
        installHint: acpInstallHint(id, process.platform),
        path: resolved.path,
        version: resolved.version,
      };
    }),
  );
}
