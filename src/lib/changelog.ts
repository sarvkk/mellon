import fs from "node:fs";
import path from "node:path";

export type ChangelogSection = {
  title: string;
  items: string[];
};

export type ChangelogEntry = {
  version: string;
  date: string | null;
  url: string | null;
  sections: ChangelogSection[];
};

export type ReleaseInfo = {
  version: string;
  channel: string;
  entries: ChangelogEntry[];
};

const ENTRY_HEADING = /^##\s+(?:\[([^\]]+)\]\(([^)]+)\)|([^\s(]+))(?:\s+\((\d{4}-\d{2}-\d{2})\))?\s*$/;
const SEMVER_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const SECTION_HEADING = /^###\s+(.+?)\s*$/;
const BULLET = /^\s*[*-]\s+(.+)$/;
const MARKDOWN_LINK = /\[([^\]]+)\]\([^)]*\)/g;

/** Turn a markdown bullet into plain text the settings panel can render. */
function toPlainText(value: string): string {
  return value
    .replace(MARKDOWN_LINK, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseChangelog(source: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let entry: ChangelogEntry | null = null;
  let section: ChangelogSection | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const heading = rawLine.match(ENTRY_HEADING);
    if (heading) {
      const version = (heading[1] ?? heading[3] ?? "").replace(/^v/, "").trim();
      if (!version || !SEMVER_VERSION.test(version)) {
        entry = null;
        section = null;
        continue;
      }
      entry = { version, date: heading[4] ?? null, url: heading[2] ?? null, sections: [] };
      entries.push(entry);
      section = null;
      continue;
    }

    if (!entry) continue;

    const sectionHeading = rawLine.match(SECTION_HEADING);
    if (sectionHeading) {
      section = { title: sectionHeading[1].trim(), items: [] };
      entry.sections.push(section);
      continue;
    }

    const bullet = rawLine.match(BULLET);
    if (bullet && section) {
      const item = toPlainText(bullet[1]);
      if (item) section.items.push(item);
    }
  }

  return entries.filter((item) => item.sections.some((group) => group.items.length > 0));
}

function readRootFile(name: string): string | null {
  const candidates = [
    path.join(process.cwd(), name),
    path.join(path.dirname(process.execPath), name),
  ];
  for (const candidate of candidates) {
    try {
      return fs.readFileSync(candidate, "utf8");
    } catch {
      // try the next location
    }
  }
  return null;
}

export function readReleaseInfo(limit = 5): ReleaseInfo {
  let version = "0.0.0";
  const pkg = readRootFile("package.json");
  if (pkg) {
    try {
      version = String(JSON.parse(pkg).version ?? version);
    } catch {
      // keep the fallback
    }
  }

  const changelog = readRootFile("CHANGELOG.md");
  const entries = changelog ? parseChangelog(changelog) : [];

  return {
    version,
    channel: version.includes("-") ? "prerelease" : "stable",
    entries: entries.slice(0, limit),
  };
}
