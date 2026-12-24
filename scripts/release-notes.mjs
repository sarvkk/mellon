import { readFile } from "node:fs/promises";
import path from "node:path";
import changelog from "@semantic-release/changelog";
import { generateNotes as fromCommits } from "@semantic-release/release-notes-generator";

// A versioned entry already bundled with the installers takes precedence.
async function versionedEntry({ cwd, nextRelease }) {
  const source = await readFile(path.join(cwd, "CHANGELOG.md"), "utf8");
  return source.split(/(?=^## )/m)
    .find((entry) => entry.startsWith(`## [${nextRelease.version}](`))?.trim();
}

export async function generateNotes(config, context) {
  return (await versionedEntry(context)) || fromCommits(config, context);
}

export async function prepare(_config, context) {
  if (!(await versionedEntry(context))) {
    await changelog.prepare({ changelogTitle: "# Changelog" }, context);
  }
}
