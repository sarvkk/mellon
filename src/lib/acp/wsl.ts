/**
 * Pure helpers for targeting a WSL distribution from a Windows host.
 * The ACP transport always spawns a local process; on Windows with WSL enabled
 * that process is `wsl.exe` and its prefix args launch the real agent inside
 * the chosen Linux distribution.
 */

export interface WslTarget {
  distro?: string;
  wslBin: string;
}

export interface AcpSpawnSpec {
  bin: string;
  args: string[];
  cwd: string;
  env: Record<string, string | undefined>;
}

export function getWslTarget(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): WslTarget | null {
  if (platform !== "win32") return null;
  const distro = env.MELLON_WSL_DISTRO?.trim();
  const enabledRaw = (env.MELLON_USE_WSL || "").trim().toLowerCase();
  const enabled = ["1", "true", "yes", "on"].includes(enabledRaw);
  if (!distro && !enabled) return null;
  return {
    distro: distro || undefined,
    wslBin: env.MELLON_WSL_BIN?.trim() || "wsl.exe",
  };
}

/** Prefix arguments that execute `command` inside the WSL target. */
export function buildWslCommandPrefix(target: WslTarget, command: string): string[] {
  return [...(target.distro ? ["-d", target.distro] : []), "--", command];
}

export function buildWslCommandArgs(
  target: WslTarget,
  command: string,
  args: string[],
): string[] {
  return [...buildWslCommandPrefix(target, command), ...args];
}

/**
 * Converts a Windows filesystem path into the equivalent WSL path
 * (`C:\Users\me\proj` -> `/mnt/c/Users/me/proj`, `\\wsl$\Ubuntu\home\me` ->
 * `/home/me`). Non-Windows-looking inputs are returned unchanged.
 */
export function windowsPathToWslPath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;
  const unc = trimmed.match(/^\\\\wsl(?:\$|\.localhost)\\[^\\]+\\(.*)$/i);
  if (unc) {
    return `/${unc[1].replace(/\\/g, "/").replace(/^\/+/, "")}`;
  }
  const drive = trimmed.match(/^([A-Za-z]):[\\/]?(.*)$/);
  if (drive) {
    const letter = drive[1].toLowerCase();
    const rest = drive[2].replace(/\\/g, "/").replace(/^\/+/, "");
    return rest ? `/mnt/${letter}/${rest}` : `/mnt/${letter}`;
  }
  if (/^[A-Za-z]:$/.test(trimmed)) return `/mnt/${trimmed[0].toLowerCase()}`;
  return trimmed.replace(/\\/g, "/");
}

/** Wraps a normal local spawn spec with `wsl.exe` prefix args when enabled. */
export function applyWslSpawn(
  spec: AcpSpawnSpec,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): AcpSpawnSpec {
  const target = getWslTarget(env, platform);
  if (!target) return spec;
  return {
    ...spec,
    bin: target.wslBin,
    args: buildWslCommandArgs(target, spec.bin, spec.args),
  };
}
