import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 256 * 1024 * 1024;
const stores = new Set(["mellon.db", "profile.json", "knowledge-graph.json"]);
const collections = {
  notes: /^[^/\\<>:"|?*\0]+\.md$/i,
  "turn-journal": /^[a-f0-9]{64}\.ndjson$/,
};

function isWorkspaceFile(name) {
  if (stores.has(name)) return true;
  const parts = name.split("/");
  if (parts.length !== 2) return false;
  const [directory, file] = parts;
  return Object.hasOwn(collections, directory) && collections[directory].test(file);
}

function assertPlainFile(file) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error(`Expected a regular workspace file at ${file}.`);
  return info;
}

function exportWorkspace(home, archive) {
  const db = path.resolve(process.env.MELLON_DB_PATH || path.join(home, "mellon.db"));
  if (["-wal", "-journal"].some((suffix) => fs.existsSync(db + suffix))) {
    throw new Error("Close Mellon and recover the SQLite journal before exporting.");
  }
  const files = [];
  let bytes = 0;
  const add = (name, file) => {
    const info = assertPlainFile(file);
    if (!info) return;
    bytes += info.size;
    if (bytes > MAX_BYTES * 0.7) throw new Error("Workspace is too large for a single archive.");
    files.push({ name, bytes: fs.readFileSync(file).toString("base64") });
  };
  for (const name of stores) add(name, name === "mellon.db" ? db : path.join(home, name));
  for (const directory of Object.keys(collections)) {
    const folder = path.join(home, directory);
    const info = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (!info?.isDirectory()) continue;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const name = `${directory}/${entry.name}`;
      if (entry.isFile() && isWorkspaceFile(name)) add(name, path.join(folder, entry.name));
    }
  }
  if (!files.length) throw new Error("No workspace files were found.");
  fs.writeFileSync(archive, JSON.stringify({ version: 1, files }), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}

function importWorkspace(archive, home) {
  const info = assertPlainFile(archive);
  if (!info || info.size > MAX_BYTES) throw new Error("Archive is missing or exceeds the size limit.");
  const data = JSON.parse(fs.readFileSync(archive, "utf8"));
  if (data?.version !== 1 || !Array.isArray(data.files) || !data.files.length) {
    throw new Error("Unsupported Mellon workspace archive.");
  }
  const files = new Map();
  for (const entry of data.files) {
    if (!entry || typeof entry.name !== "string" || !isWorkspaceFile(entry.name) ||
        typeof entry.bytes !== "string" || files.has(entry.name)) {
      throw new Error("Invalid or duplicated workspace archive entry.");
    }
    const content = Buffer.from(entry.bytes, "base64");
    if (content.toString("base64") !== entry.bytes) throw new Error("Invalid workspace file encoding.");
    if (entry.name === "mellon.db" && content.toString("utf8", 0, 16) !== "SQLite format 3\0") {
      throw new Error("Invalid SQLite workspace file.");
    }
    files.set(entry.name, content);
  }
  fs.mkdirSync(home, { mode: 0o700 });
  try {
    for (const [name, content] of files) {
      const destination = path.join(home, name);
      fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
      fs.writeFileSync(destination, content, { flag: "wx", mode: 0o600, flush: true });
    }
  } catch (error) {
    fs.rmSync(home, { recursive: true, force: true });
    throw error;
  }
}

const [operation, input, output] = process.argv.slice(2);
try {
  if (!input || !output || (operation !== "export" && operation !== "import")) {
    throw new Error("Usage: pnpm transfer:workspace export <workspace directory> <archive> or import <archive> <new workspace directory>.");
  }
  if (operation === "export") exportWorkspace(path.resolve(input), path.resolve(output));
  else importWorkspace(path.resolve(input), path.resolve(output));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
