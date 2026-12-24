import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getMellonHome } from "./backup";
import { getImageMimeType } from "./local-media";
import { listRegisteredProjectPaths } from "./project-registry";

export const MAX_LOCAL_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MiB

export type LocalMediaResolution =
  | {
      ok: true;
      realPath: string;
      mimeType: string;
      size: number;
      mtimeMs: number;
      etag: string;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 413 | 415;
      error: string;
    };

function safeRealpathSync(dirPath: string): string | null {
  try {
    return fs.realpathSync(path.resolve(dirPath));
  } catch {
    return null;
  }
}

/**
 * Returns the canonical directories from which `/api/media` is permitted to
 * serve generated or workspace images:
 * - Current workspace & `ACP_DEFAULT_CWD`
 * - Registered project paths (`~/.mellon/projects.json`)
 * - Agent artifact/brain directories (`~/.gemini`, `~/.t3/userdata`, `~/.mellon`,
 *   `~/.claude`, `~/.codex`, `~/.copilot`, `~/.local/share/opencode`)
 */
export function getAllowedMediaRoots(extraRoots?: string[]): string[] {
  const home = os.homedir();
  const candidates: Array<string | undefined> = [
    process.cwd(),
    process.env.ACP_DEFAULT_CWD,
    getMellonHome(),
    path.join(home, ".gemini"),
    path.join(home, ".t3", "userdata"),
    path.join(home, ".claude"),
    path.join(home, ".codex"),
    path.join(home, ".copilot"),
    path.join(home, ".local", "share", "opencode"),
    ...listRegisteredProjectPaths(),
    ...(extraRoots ?? []),
  ];

  const roots = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || !candidate.trim()) continue;
    const real = safeRealpathSync(candidate);
    if (!real) continue;
    const parsed = path.parse(real);
    if (real === parsed.root) continue;
    roots.add(real);
  }
  return Array.from(roots);
}

function isWithinRoot(filePath: string, root: string): boolean {
  if (filePath === root) return true;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return filePath.startsWith(prefix);
}

/**
 * Validates and stats a requested local image path asynchronously so Node's
 * event loop is never blocked.
 */
export async function resolveAllowedLocalImage(
  rawPath: string,
  extraRoots?: string[],
): Promise<LocalMediaResolution> {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return { ok: false, status: 400, error: "Missing or invalid image path." };
  }

  const mimeType = getImageMimeType(trimmed);
  if (!mimeType) {
    return { ok: false, status: 415, error: "Unsupported media type." };
  }

  const absolute = path.resolve(trimmed);
  let realPath: string;
  try {
    realPath = await fsp.realpath(absolute);
  } catch {
    return { ok: false, status: 404, error: "Image file not found." };
  }

  // Re-verify extension on the symlink-resolved target path.
  const resolvedMime = getImageMimeType(realPath);
  if (!resolvedMime) {
    return { ok: false, status: 415, error: "Unsupported media type." };
  }

  const allowedRoots = getAllowedMediaRoots(extraRoots);
  const allowed = allowedRoots.some((root) => isWithinRoot(realPath, root));
  if (!allowed) {
    return { ok: false, status: 403, error: "Image path is outside allowed directories." };
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(realPath);
  } catch {
    return { ok: false, status: 404, error: "Image file not found." };
  }

  if (!stat.isFile()) {
    return { ok: false, status: 400, error: "Requested path is not a file." };
  }

  if (stat.size > MAX_LOCAL_IMAGE_BYTES) {
    return { ok: false, status: 413, error: "Image exceeds maximum allowed size." };
  }

  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  return {
    ok: true,
    realPath,
    mimeType: resolvedMime,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    etag,
  };
}
