// Next's standalone output omits static assets and public files. Copy them next
// to server.js so `node .next/standalone/server.js` is a complete app on its own.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("[postbuild] .next/standalone/server.js not found; is output: 'standalone' set?");
  process.exit(1);
}

function copy(source, target) {
  if (!fs.existsSync(source)) return;
  fs.cpSync(source, target, { recursive: true });
  console.log(`[postbuild] ${path.relative(root, source)} -> ${path.relative(root, target)}`);
}

copy(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"));
copy(path.join(root, "public"), path.join(standalone, "public"));
// Read at runtime by /api/release so Settings can show the changelog offline.
copy(path.join(root, "CHANGELOG.md"), path.join(standalone, "CHANGELOG.md"));

// Next writes a minimal package.json into standalone, but it may not carry the
// version. Make sure /api/release can always read it.
const sourcePkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const standalonePkgPath = path.join(standalone, "package.json");
let standalonePkg = {};
try {
  standalonePkg = JSON.parse(fs.readFileSync(standalonePkgPath, "utf8"));
} catch {
  // server.js may not ship a package.json
}
fs.writeFileSync(
  standalonePkgPath,
  `${JSON.stringify({ ...standalonePkg, name: sourcePkg.name, version: sourcePkg.version }, null, 2)}\n`,
);
