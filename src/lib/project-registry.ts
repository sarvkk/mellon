import { studyCwd } from "./acp/study-lane";
import fs from "node:fs";
import path from "node:path";
import { readJsonWithBackupFallback, writeFileAtomicSync } from "./fs-atomic";
import { versionedJsonString, type SchemaKind } from "./store-schema";
import { backupFile, getMellonHome } from "./backup";

function registryFile(): string {
  return path.join(getMellonHome(), "projects.json");
}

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

const PROJECTS_SCHEMA_VERSION = 1;

function migrateProjectsDocument(raw: unknown): { paths: string[]; migrated: boolean; fromVersion: number } {
  const record =
    raw && typeof raw === "object" ? ({ ...(raw as Record<string, unknown>) } as Record<string, unknown>) : {};
  const rawVersion = record.version;
  const version =
    typeof rawVersion === "number" && Number.isFinite(rawVersion) && rawVersion >= 0
      ? Math.floor(rawVersion)
      : 0;
  if (version > PROJECTS_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported projects schema version ${version} (this build supports up to v${PROJECTS_SCHEMA_VERSION}).`,
    );
  }
  const paths = Array.isArray(record.paths)
    ? record.paths.filter((p): p is string => typeof p === "string" && p.length > 0)
    : [];
  return { paths, migrated: version < PROJECTS_SCHEMA_VERSION, fromVersion: version };
}

function readRegisteredPaths(): string[] {
  try {
    const file = registryFile();
    const raw = readJsonWithBackupFallback<unknown>(file);
    if (raw === null || raw === undefined) return [];
    const migrated = migrateProjectsDocument(raw);
    if (migrated.migrated) {
      backupFile(
        file,
        migrated.fromVersion === 0 ? "pre-migrate-legacy" : `pre-migrate-v${migrated.fromVersion}`,
      );
      writeRegisteredPathsInternal(migrated.paths);
    }
    return migrated.paths;
  } catch {
    return [];
  }
}

function writeRegisteredPathsInternal(paths: string[]): void {
  const unique = Array.from(new Set(paths));
  const file = registryFile();
  const kind: SchemaKind = "projects";
  writeFileAtomicSync(
    file,
    versionedJsonString(kind, {
      updatedAt: new Date().toISOString(),
      paths: unique,
    }),
    { backup: true },
  );
}

function writeRegisteredPaths(paths: string[]): void {
  // Refuse to overwrite a store written by a newer build.
  const file = registryFile();
  const raw = readJsonWithBackupFallback<unknown>(file);
  if (raw !== null && raw !== undefined) {
    migrateProjectsDocument(raw);
  }
  writeRegisteredPathsInternal(paths);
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
      // ignore disk errors if home dir is read-only or store is from a newer build
    }
  }
  return real;
}

export function listRegisteredProjectPaths(): string[] {
  return readRegisteredPaths();
}

/**
 * Returns true if `dirPath` matches the server workspace, `ACP_DEFAULT_CWD`,
 * or a project previously registered in `~/.mellon/projects.json`.
 */
export function isAllowedProjectPath(dirPath: string): boolean {
  const real = safeRealpath(dirPath);
  if (!real || isFilesystemRoot(real)) return false;

  const builtInRoots = [process.cwd(), process.env.ACP_DEFAULT_CWD, studyCwd()]
    .filter((p): p is string => Boolean(p && p.trim()))
    .map((p) => safeRealpath(p))
    .filter((p): p is string => p !== null);

  if (builtInRoots.includes(real)) return true;

  const registered = readRegisteredPaths();
  return registered.includes(real);
}
