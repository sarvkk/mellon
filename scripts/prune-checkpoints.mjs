import { execFileSync } from "node:child_process";
import path from "node:path";

const [projectPath, ...flags] = process.argv.slice(2);
const ageFlag = flags.find((flag) => flag.startsWith("--older-than-days="));
const days = ageFlag ? Number(ageFlag.slice("--older-than-days=".length)) : 30;
const apply = flags.includes("--apply");

function runGit(args, input) {
  return execFileSync("git", args, {
    cwd: path.resolve(projectPath),
    encoding: "utf8",
    input,
    timeout: 20_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

try {
  if (!projectPath || !Number.isSafeInteger(days) || days < 1 ||
      flags.some((flag) => flag !== "--apply" && flag !== ageFlag)) {
    throw new Error("Usage: pnpm prune:checkpoints <project directory> [--older-than-days=30] [--apply]");
  }
  const cutoff = Date.now() - days * 86_400_000;
  const rows = runGit([
    "for-each-ref", "--format=%(refname)%09%(objectname)%09%(creatordate:unix)",
    "refs/mellon/checkpoints/",
  ]).trim().split("\n");
  const candidates = [];
  for (const row of rows) {
    const [ref, commit, created] = row.split("\t");
    if (!/^refs\/mellon\/checkpoints\/cp-[a-z0-9-]+$/.test(ref) ||
        !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit) ||
        !Number.isFinite(Number(created)) || Number(created) * 1000 >= cutoff) continue;
    let metadata;
    try {
      metadata = JSON.parse(runGit(["show", "-s", "--format=%B", commit]));
    } catch {
      continue;
    }
    if (!metadata || typeof metadata !== "object" || metadata.trackId || metadata.turnId ||
        metadata.label === "Before checkpoint revert") continue;
    candidates.push({ ref, commit });
  }
  if (apply && candidates.length) {
    const commands = candidates.map(({ ref, commit }) => `delete ${ref} ${commit}`);
    runGit(["update-ref", "--stdin"], ["start", ...commands, "prepare", "commit", ""].join("\n"));
  }
  for (const { ref } of candidates) console.log(ref);
  console.log(`${candidates.length} unlinked checkpoint(s) ${apply ? "removed" : "eligible for removal"}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
