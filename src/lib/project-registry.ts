import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REGISTRY_DIR = path.join(os.homedir(), ".mellon");
const REGISTRY_FILE = path.join(REGISTRY_DIR, "projects.json");

function safeRealpath(dirPath: string): string | null {
  try {
    const resolved = path.resolve(dirPath);
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) return null;
    return fs.realpathSync(resolved);
  } catch {
    return null;
  }
}

function isFilesystemRoot(dirPath: string): boolean {
  const parsed = path.parse(dirPath);
  return dirPath === parsed.root;
}

function readRegisteredPaths(): string[] {
  try {
    if (!fs.existsSync(REGISTRY_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(REGISTRY_FILE, "utf8")) as {
      paths?: unknown;
    };
    if (!Array.isArray(raw.paths)) return [];
    return raw.paths.filter((p): p is string => typeof p === "string" && p.length > 0);
  } catch {
    return [];
  }
}

function writeRegisteredPaths(paths: string[]): void {
  fs.mkdirSync(REGISTRY_DIR, { recursive: true });
  const unique = Array.from(new Set(paths));
  fs.writeFileSync(
    REGISTRY_FILE,
    `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), paths: unique }, null, 2)}\n`,
    "utf8",
  );
}

/**
 * Registers a local directory in ~/.mellon/projects.json so server-side routes
 * can validate client-supplied `cwd` and `projectPath` values.
 */
export function registerProjectPath(dirPath: string): string | null {
  const real = safeRealpath(dirPath);
  if (!real || isFilesystemRoot(real)) return null;
  const existing = readRegisteredPaths();
  if (!existing.includes(real)) {
    try {
      writeRegisteredPaths([...existing, real]);
    } catch {
      // ignore disk errors if home dir is read-only
    }
  }
  return real;
}

/**
 * Returns true if `dirPath` matches the server workspace, `ACP_DEFAULT_CWD`,
 * or a project previously registered in `~/.mellon/projects.json`.
 */
export function isAllowedProjectPath(dirPath: string): boolean {
  const real = safeRealpath(dirPath);
  if (!real || isFilesystemRoot(real)) return false;

  const builtInRoots = [process.cwd(), process.env.ACP_DEFAULT_CWD]
    .filter((p): p is string => Boolean(p && p.trim()))
    .map((p) => safeRealpath(p))
    .filter((p): p is string => p !== null);

  if (builtInRoots.includes(real)) return true;

  const registered = readRegisteredPaths();
  return registered.includes(real);
}
