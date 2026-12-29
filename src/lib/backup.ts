import { hasSQLiteSidecars, workspaceSnapshot } from "./sqlite-files";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_BACKUPS_PER_FILE = 8;

export function getMellonHome(): string {
  const override = process.env.MELLON_HOME?.trim();
  return override ? path.resolve(override) : path.join(os.homedir(), ".mellon");
}


function pruneBackups(dir: string, baseName: string): void {
  try {
    const mine = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(`${baseName}.`) && f.endsWith(".bak"))
      .map((f) => {
        const full = path.join(dir, f);
        let mtime = 0;
        try {
          mtime = fs.statSync(full).mtimeMs;
        } catch {
          // ignore
        }
        return { full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of mine.slice(MAX_BACKUPS_PER_FILE)) {
      try {
        if (!hasSQLiteSidecars(stale.full)) fs.unlinkSync(stale.full);
      } catch {
        // ignore
      }
    }
  } catch {
    // best-effort pruning
  }
}

/**
 * Copies a file into `~/.mellon/backups/` with a timestamped, labeled suffix.
 * Used before schema migrations and before app-version updates.
 */
export function backupFile(
  filePath: string,
  label = "backup",
  homeDir?: string,
  snapshot?: Uint8Array,
): string | null {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) return null;
  const dir = path.join(homeDir ?? getMellonHome(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(resolved);
  const safeLabel = label.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 48) || "backup";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let target = path.join(dir, `${base}.${safeLabel}.${stamp}.bak`);
  if (fs.existsSync(target)) {
    target = path.join(dir, `${base}.${safeLabel}.${stamp}-${Math.random().toString(36).slice(2, 8)}.bak`);
  }
  if (snapshot) fs.writeFileSync(target, snapshot, { flag: "wx", mode: 0o600, flush: true });
  else fs.copyFileSync(resolved, target, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(target, 0o600);
  // Frequent startup snapshots must never evict migration or recovery backups.
  pruneBackups(dir, `${base}.${safeLabel}`);
  return target;
}

function readPackageVersion(): string | null {
  const candidates = [
    path.join(process.cwd(), "package.json"),
    path.resolve(__dirname, "..", "..", "package.json"),
  ];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version) return parsed.version;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export interface PreUpdateBackupResult {
  created: boolean;
  previousVersion?: string;
  nextVersion?: string;
  backupDir?: string;
}

/**
 * Before the app version changes (an update or a schema release), snapshot the
 * local stores into a single backup directory. First run just records the
 * current version so a fresh install does not create empty backups.
 */
export function maybeBackupBeforeAppUpdate(options?: {
  appVersion?: string;
  stores?: string[];
  homeDir?: string;
}): PreUpdateBackupResult {
  const home = options?.homeDir ?? getMellonHome();
  const nextVersion = options?.appVersion ?? readPackageVersion();
  if (!nextVersion) return { created: false };

  const markerPath = path.join(home, ".last-app-version");
  let previousVersion: string | undefined;
  try {
    if (fs.existsSync(markerPath)) {
      previousVersion = fs.readFileSync(markerPath, "utf8").trim() || undefined;
    }
  } catch {
    // treat unreadable marker as first run
  }

  if (!previousVersion) {
    try {
      fs.mkdirSync(home, { recursive: true });
      fs.writeFileSync(markerPath, `${nextVersion}\n`, "utf8");
    } catch {
      // ignore read-only home
    }
    return { created: false, nextVersion };
  }
  if (previousVersion === nextVersion) {
    return { created: false, previousVersion, nextVersion };
  }

  const stores = options?.stores ?? [
    path.join(home, "mellon.db"),
    path.join(home, "projects.json"),
    path.join(home, "profile.json"),
    path.join(home, "knowledge-graph.json"),
  ];

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(
    home,
    "backups",
    `pre-update-${previousVersion}-to-${nextVersion}-${stamp}`,
  );
  let attempted = 0;
  let copied = 0;
  for (const store of stores) {
    if (!fs.existsSync(store)) continue;
    attempted += 1;
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      const target = path.join(backupDir, path.basename(store));
      if (path.basename(store) === "mellon.db") {
        fs.writeFileSync(target, workspaceSnapshot(store), { mode: 0o600, flush: true });
      } else {
        fs.copyFileSync(store, target);
      }
      copied += 1;
    } catch {
      // keep backing up the rest
    }
  }
  if (attempted === copied) {
    try {
      fs.mkdirSync(home, { recursive: true });
      fs.writeFileSync(markerPath, `${nextVersion}\n`, "utf8");
    } catch {
      // ignore
    }
  }
  return {
    created: copied > 0,
    previousVersion,
    nextVersion,
    backupDir: copied > 0 ? backupDir : undefined,
  };
}

const MAINTENANCE_KEY = "__mellon_startup_maintenance_v1__";

/**
 * Runs once per server process before routes touch local stores.
 */
export function ensureStartupMaintenance(): void {
  const g = globalThis as Record<string, unknown>;
  if (g[MAINTENANCE_KEY]) return;
  g[MAINTENANCE_KEY] = true;
  try {
    maybeBackupBeforeAppUpdate();
  } catch {
    // startup backup is best-effort and must never block the app
  }
}
