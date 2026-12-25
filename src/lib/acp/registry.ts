import fs from "node:fs";
import path from "node:path";
import { getMellonHome } from "@/lib/backup";
import { writeFileAtomicSync } from "@/lib/fs-atomic";
import {
  ACP_AGENTS,
  ACP_AGENT_IDS,
  ACP_CLI_AGENT_IDS,
  type AcpAgentConfig,
  type AcpAgentId,
} from "./protocol";

export interface AcpAgentOverride {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  label?: string;
  shortLabel?: string;
  description?: string;
}

export interface AcpRegistrySnapshot {
  baseConfigPath: string | null;
  userConfigPath: string;
  defaultAgent: AcpAgentId | null;
  agents: Record<AcpAgentId, AcpAgentConfig>;
  /** Overrides loaded from the user config file (used by Settings → Models & Agents). */
  overrides: Partial<Record<AcpAgentId, AcpAgentOverride>>;
  configPaths: string[];
}

interface ParsedConfigFile {
  raw: Record<string, unknown> | null;
  defaultAgent: AcpAgentId | null;
  overrides: Partial<Record<AcpAgentId, AcpAgentOverride>>;
}

function isCliAgentId(value: string): value is AcpAgentId {
  return (ACP_CLI_AGENT_IDS as string[]).includes(value);
}

function cleanString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 32)
    .map((item) => item.slice(0, 300));
  return out.length > 0 ? out : [];
}

function parseEnvRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, rawValue] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 64) break;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (typeof rawValue !== "string") continue;
    out[key] = rawValue.slice(0, 1000);
    count += 1;
  }
  return out;
}

export function parseAcpAgentOverride(value: unknown): AcpAgentOverride {
  const override: AcpAgentOverride = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return override;
  const record = value as Record<string, unknown>;
  const command = cleanString(record.command, 500);
  if (command) override.command = command;
  if (Array.isArray(record.args)) override.args = parseStringArray(record.args);
  if (record.env && typeof record.env === "object") {
    const env = parseEnvRecord(record.env);
    if (env) override.env = env;
  }
  const label = cleanString(record.label, 120);
  if (label) override.label = label;
  const shortLabel = cleanString(record.shortLabel, 60);
  if (shortLabel) override.shortLabel = shortLabel;
  const description = cleanString(record.description, 400);
  if (description) override.description = description;
  return override;
}

function readJsonFile(filePath: string): Record<string, unknown> | null {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function parseAcpConfigFile(raw: Record<string, unknown> | null): ParsedConfigFile {
  if (!raw) return { raw: null, defaultAgent: null, overrides: {} };
  const defaultAgentRaw = typeof raw.defaultAgent === "string" ? raw.defaultAgent.trim() : "";
  const defaultAgent = isCliAgentId(defaultAgentRaw) ? defaultAgentRaw : null;
  const overrides: Partial<Record<AcpAgentId, AcpAgentOverride>> = {};
  const agents = raw.agents;
  if (agents && typeof agents === "object" && !Array.isArray(agents)) {
    for (const [id, value] of Object.entries(agents as Record<string, unknown>)) {
      if (!isCliAgentId(id)) continue;
      const before = JSON.stringify(overrides[id] ?? {});
      const parsed = parseAcpAgentOverride(value);
      if (Object.keys(parsed).length > 0 || before !== "{}") {
        overrides[id] = parsed;
      }
    }
  }
  return { raw, defaultAgent, overrides };
}

function findBaseConfigPath(env: NodeJS.ProcessEnv): string | null {
  const explicit = env.MELLON_ACP_BASE_CONFIG?.trim();
  if (explicit) {
    const resolved = path.resolve(explicit);
    return fs.existsSync(resolved) ? resolved : null;
  }
  const candidates = [
    path.join(process.cwd(), "acp.config.json"),
    path.join(process.cwd(), "..", "..", "acp.config.json"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

export function resolveUserAcpConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.MELLON_ACP_CONFIG?.trim();
  if (explicit) return path.resolve(explicit);
  return path.join(getMellonHome(), "acp.config.json");
}

function applyOverride(base: AcpAgentConfig, override: AcpAgentOverride): AcpAgentConfig {
  return {
    ...base,
    ...(override.command ? { command: override.command } : {}),
    ...(override.args ? { args: override.args } : {}),
    ...(override.env ? { env: override.env } : {}),
    ...(override.label ? { label: override.label } : {}),
    ...(override.shortLabel ? { shortLabel: override.shortLabel } : {}),
    ...(override.description ? { description: override.description } : {}),
  };
}

function fileStamp(filePath: string | null): string {
  if (!filePath) return "";
  try {
    const st = fs.statSync(filePath);
    return `${filePath}:${st.mtimeMs}:${st.size}`;
  } catch {
    return `${filePath}:missing`;
  }
}

let cachedDefaultRegistry: { key: string; snapshot: AcpRegistrySnapshot } | null = null;

export function loadAcpRegistry(env: NodeJS.ProcessEnv = process.env): AcpRegistrySnapshot {
  const baseConfigPath = findBaseConfigPath(env);
  const userConfigPath = resolveUserAcpConfigPath(env);
  const cacheKey = env === process.env ? `${fileStamp(baseConfigPath)}|${fileStamp(userConfigPath)}` : null;
  if (cacheKey && cachedDefaultRegistry && cachedDefaultRegistry.key === cacheKey) {
    return cachedDefaultRegistry.snapshot;
  }

  const base = parseAcpConfigFile(baseConfigPath ? readJsonFile(baseConfigPath) : null);
  const user = parseAcpConfigFile(readJsonFile(userConfigPath));

  const mergedOverrides: Partial<Record<AcpAgentId, AcpAgentOverride>> = {};
  for (const id of ACP_CLI_AGENT_IDS) {
    const b = base.overrides[id];
    const u = user.overrides[id];
    if (!b && !u) continue;
    mergedOverrides[id] = {
      ...b,
      ...u,
      ...(b?.env || u?.env ? { env: { ...b?.env, ...u?.env } } : {}),
    };
  }

  const agents = {} as Record<AcpAgentId, AcpAgentConfig>;
  for (const id of ACP_AGENT_IDS) {
    const baseAgent = ACP_AGENTS[id];
    const override = mergedOverrides[id];
    agents[id] = override ? applyOverride(baseAgent, override) : baseAgent;
  }

  const snapshot: AcpRegistrySnapshot = {
    baseConfigPath,
    userConfigPath,
    defaultAgent: user.defaultAgent ?? base.defaultAgent,
    agents,
    overrides: user.overrides,
    configPaths: [baseConfigPath, userConfigPath].filter((p): p is string => Boolean(p)),
  };
  if (cacheKey) {
    cachedDefaultRegistry = { key: cacheKey, snapshot };
  }
  return snapshot;
}

export function getAcpAgentConfig(
  agentId: AcpAgentId,
  env: NodeJS.ProcessEnv = process.env,
): AcpAgentConfig {
  return loadAcpRegistry(env).agents[agentId];
}

export function saveAcpAgentOverride(
  agentId: AcpAgentId,
  override: AcpAgentOverride | null,
  env: NodeJS.ProcessEnv = process.env,
): AcpRegistrySnapshot {
  if (!isCliAgentId(agentId)) {
    throw new Error(`Agent "${agentId}" does not support command overrides.`);
  }
  const userConfigPath = resolveUserAcpConfigPath(env);
  const raw: Record<string, unknown> = readJsonFile(userConfigPath) ?? {};
  const agentsRaw =
    raw.agents && typeof raw.agents === "object" && !Array.isArray(raw.agents)
      ? { ...(raw.agents as Record<string, unknown>) }
      : {};

  if (override === null) {
    delete agentsRaw[agentId];
  } else {
    const existing =
      agentsRaw[agentId] && typeof agentsRaw[agentId] === "object" && !Array.isArray(agentsRaw[agentId])
        ? (agentsRaw[agentId] as Record<string, unknown>)
        : {};
    const next: Record<string, unknown> = { ...existing };
    // Partial updates preserve fields the caller did not supply; pass an empty
    // array/object to clear args/env, or use reset:true to drop the override.
    if (override.command !== undefined) next.command = override.command;
    if (override.args !== undefined) next.args = override.args;
    if (override.env !== undefined) next.env = override.env;
    if (override.label !== undefined) next.label = override.label;
    if (override.shortLabel !== undefined) next.shortLabel = override.shortLabel;
    if (override.description !== undefined) next.description = override.description;
    agentsRaw[agentId] = next;
  }

  if (Object.keys(agentsRaw).length === 0) delete raw.agents;
  else raw.agents = agentsRaw;

  writeFileAtomicSync(userConfigPath, `${JSON.stringify(raw, null, 2)}\n`, { backup: true });
  cachedDefaultRegistry = null;
  return loadAcpRegistry(env);
}

/** Base command/args for an agent, ignoring user config (for showing reset hints). */
export function getBaseAcpAgentConfig(agentId: AcpAgentId): AcpAgentConfig {
  return ACP_AGENTS[agentId];
}
