import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { writeFileAtomicSync } from "./fs-atomic";

const execFileAsync = promisify(execFile);
const REF_PREFIX = "refs/mellon/checkpoints/";
const MAX_BUFFER = 16 * 1024 * 1024;

export interface WorkspaceCheckpoint {
  id: string;
  ref: string;
  commit: string;
  createdAt: string;
  label?: string;
  trackId?: string;
  turnId?: string;
}

export interface RevertCheckpointResult {
  restoredFiles: string[];
  deletedFiles: string[];
  safetyCheckpoint: WorkspaceCheckpoint | null;
}

function gitEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || "Mellon Checkpoint",
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || "mellon@localhost",
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || "Mellon Checkpoint",
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || "mellon@localhost",
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    ...env,
  };
}

async function git(
  cwd: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; buffer?: boolean },
): Promise<string | Buffer> {
  const result = await execFileAsync("git", args, {
    cwd,
    timeout: 20_000,
    maxBuffer: MAX_BUFFER,
    env: gitEnv(options?.env),
    encoding: options?.buffer ? "buffer" : "utf8",
  });
  return result.stdout;
}

async function gitText(
  cwd: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<string> {
  return String(await git(cwd, args, { env }));
}

export async function isGitRepository(cwd: string): Promise<boolean> {
  try {
    const out = await gitText(cwd, ["rev-parse", "--is-inside-work-tree"]);
    return out.trim() === "true";
  } catch {
    return false;
  }
}

interface SnapshotMeta {
  label?: string;
  trackId?: string;
  turnId?: string;
  createdAt?: string;
}

/**
 * Builds a tree object of the full working tree (tracked + untracked files,
 * honoring .gitignore) through a temporary index, so the user's real Git index
 * and branch history are never touched.
 */
async function writeWorkingTreeCommit(
  cwd: string,
  message: string,
  parent?: string,
): Promise<string> {
  const tmpIndex = path.join(
    os.tmpdir(),
    `mellon-checkpoint-index-${crypto.randomUUID()}`,
  );
  const env = { ...process.env, GIT_INDEX_FILE: tmpIndex };
  try {
    try {
      await gitText(cwd, ["read-tree", "HEAD"], env);
    } catch {
      // Unborn branch or no HEAD: start from an empty index.
    }
    await gitText(cwd, ["add", "-A"], env);
    const tree = (await gitText(cwd, ["write-tree"], env)).trim();
    const args = ["commit-tree", tree];
    if (parent) args.push("-p", parent);
    args.push("-m", message);
    const commit = (await gitText(cwd, args, env)).trim();
    return commit;
  } finally {
    try {
      fs.rmSync(tmpIndex, { force: true });
    } catch {
      // ignore
    }
  }
}

function validateRelativePath(relPath: string): string {
  if (!relPath || path.isAbsolute(relPath)) {
    throw new Error(`Unsafe checkpoint path: ${relPath}`);
  }
  const normalized = path.posix.normalize(relPath.replace(/\\/g, "/"));
  if (normalized.startsWith("../") || normalized === ".." || normalized.includes("/../")) {
    throw new Error(`Unsafe checkpoint path: ${relPath}`);
  }
  return normalized;
}

export async function createWorkspaceCheckpoint(
  cwd: string,
  input: SnapshotMeta & { label?: string } = {},
): Promise<WorkspaceCheckpoint | null> {
  const resolved = path.resolve(cwd);
  if (!(await isGitRepository(resolved))) return null;
  const createdAt = new Date().toISOString();
  const meta = {
    label: input.label,
    trackId: input.trackId,
    turnId: input.turnId,
    createdAt,
  };
  const commit = await writeWorkingTreeCommit(resolved, JSON.stringify(meta));
  const id = `cp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const ref = `${REF_PREFIX}${id}`;
  await gitText(resolved, ["update-ref", ref, commit]);
  return {
    id,
    ref,
    commit,
    createdAt,
    label: meta.label,
    trackId: meta.trackId,
    turnId: meta.turnId,
  };
}

function parseCheckpointMeta(message: string): SnapshotMeta {
  const trimmed = message.trim();
  try {
    const parsed = JSON.parse(trimmed) as SnapshotMeta;
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // plain commit message
  }
  return {};
}

export async function listWorkspaceCheckpoints(
  cwd: string,
  limit = 25,
  options?: { skipRepoCheck?: boolean },
): Promise<WorkspaceCheckpoint[]> {
  const resolved = path.resolve(cwd);
  if (!options?.skipRepoCheck && !(await isGitRepository(resolved))) return [];
  const count = Math.max(1, Math.trunc(limit) || 25);
  const raw = await gitText(resolved, [
    "for-each-ref",
    `--count=${count}`,
    "--sort=-creatordate",
    "--format=%1e%(refname)%00%(objectname)%00%(creatordate:iso-strict)%00%(contents)",
    REF_PREFIX,
  ]);
  const records = raw.split("\x1e");
  const checkpoints: WorkspaceCheckpoint[] = [];
  for (let i = 1; i < records.length; i++) {
    const record = records[i].replace(/\r?\n$/, "");
    if (!record) continue;
    const [ref, commit, createdRaw, ...messageParts] = record.split("\0");
    if (!ref || !commit) continue;
    const id = ref.slice(REF_PREFIX.length);
    const meta = parseCheckpointMeta(messageParts.join("\0"));
    checkpoints.push({
      id,
      ref,
      commit,
      createdAt: meta.createdAt || createdRaw || new Date().toISOString(),
      label: meta.label,
      trackId: meta.trackId,
      turnId: meta.turnId,
    });
  }
  return checkpoints;
}

async function readBlobAtCommit(cwd: string, commit: string, relPath: string): Promise<Buffer> {
  const data = await git(cwd, ["show", `${commit}:${relPath}`], { buffer: true });
  return data as Buffer;
}

/**
 * Restores the working tree to the checkpoint's snapshot. Files that changed or
 * were deleted are restored from the hidden ref; files added after the snapshot
 * are removed. Takes a safety checkpoint of the current tree first so a revert
 * can itself be reverted.
 */
export async function revertToCheckpoint(
  cwd: string,
  checkpointId: string,
): Promise<RevertCheckpointResult> {
  const resolved = path.resolve(cwd);
  if (!(await isGitRepository(resolved))) {
    throw new Error("This project is not a Git repository.");
  }
  const targetRef = checkpointId.startsWith("refs/")
    ? checkpointId
    : `${REF_PREFIX}${checkpointId}`;
  if (!/^refs\/mellon\/checkpoints\/cp-[a-z0-9-]+$/.test(targetRef)) {
    throw new Error("Invalid Mellon checkpoint reference.");
  }
  const targetCommit = (
    await gitText(resolved, ["rev-parse", "--verify", `${targetRef}^{commit}`])
  ).trim();

  const safetyCheckpoint = await createWorkspaceCheckpoint(resolved, {
    label: "Before checkpoint revert",
  });
  if (!safetyCheckpoint) throw new Error("Could not save the current working tree before reverting.");

  const currentCommit = safetyCheckpoint.commit;

  const raw = await gitText(resolved, [
    "diff",
    "--name-status",
    "-z",
    targetCommit,
    currentCommit,
  ]);
  const parts = raw.split("\0").filter((part) => part.length > 0);
  const restoredFiles: string[] = [];
  const deletedFiles: string[] = [];

  const readBlobMode = async (relPath: string): Promise<number> => {
    try {
      const entry = (await gitText(resolved, ["ls-tree", targetCommit, "--", relPath])).trim();
      const gitMode = entry.split(/\s+/)[0];
      if (gitMode === "100755") return 0o755;
    } catch {
      // fall through to default mode
    }
    return 0o644;
  };

  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    if (!status) continue;
    if (status.startsWith("R") || status.startsWith("C")) {
      const oldPath = validateRelativePath(parts[i++] || "");
      const newPath = validateRelativePath(parts[i++] || "");
      // The current tree renamed oldPath -> newPath: remove newPath, restore oldPath.
      const newFull = path.join(resolved, newPath);
      if (fs.existsSync(newFull)) {
        fs.rmSync(newFull, { force: true });
        deletedFiles.push(newPath);
      }
      const [oldData, oldMode] = await Promise.all([
        readBlobAtCommit(resolved, targetCommit, oldPath),
        readBlobMode(oldPath),
      ]);
      const oldFull = path.join(resolved, oldPath);
      fs.mkdirSync(path.dirname(oldFull), { recursive: true });
      writeFileAtomicSync(oldFull, oldData, { backup: false, mode: oldMode });
      restoredFiles.push(oldPath);
      continue;
    }
    const relPath = validateRelativePath(parts[i++] || "");
    const fullPath = path.join(resolved, relPath);
    if (status === "A") {
      if (fs.existsSync(fullPath)) {
        fs.rmSync(fullPath, { force: true });
        deletedFiles.push(relPath);
      }
      continue;
    }
    // M, D, T: restore the file from the snapshot.
    const [data, mode] = await Promise.all([
      readBlobAtCommit(resolved, targetCommit, relPath),
      readBlobMode(relPath),
    ]);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileAtomicSync(fullPath, data, { backup: false, mode });
    restoredFiles.push(relPath);
  }

  return { restoredFiles, deletedFiles, safetyCheckpoint };
}
