// Next's standalone output omits static assets and public files. Copy them next
// to server.js so `node .next/standalone/server.js` is a complete app on its own.
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("[postbuild] .next/standalone/server.js not found; is output: 'standalone' set?");
  process.exit(1);
}

// Electron excludes the repository's node_modules. Ship the updater and its
// dependencies beside the server, leaving Electron's built-in API external.
await build({
  entryPoints: [require.resolve("electron-updater")],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  outfile: path.join(standalone, "electron-updater.cjs"),
});

function copy(source, target) {
  if (!fs.existsSync(source)) return;
  fs.cpSync(source, target, { recursive: true });
  console.log(`[postbuild] ${path.relative(root, source)} -> ${path.relative(root, target)}`);
}

copy(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"));
copy(path.join(root, "public"), path.join(standalone, "public"));
// Read at runtime by /api/release so Settings can show the changelog offline.
copy(path.join(root, "CHANGELOG.md"), path.join(standalone, "CHANGELOG.md"));
// Base ACP agent registry config (user overrides live in ~/.mellon/acp.config.json).
copy(path.join(root, "acp.config.json"), path.join(standalone, "acp.config.json"));
// sql.js-fts5 backs the SQLite layer on Node < 22.5 (FTS5-enabled wasm build).
copy(
  path.join(root, "node_modules", "sql.js-fts5", "dist", "sql-wasm.wasm"),
  path.join(standalone, "node_modules", "sql.js-fts5", "dist", "sql-wasm.wasm"),
);
// serverExternalPackages keeps sql.js-fts5 as a runtime require; ship its JS entry too.
copy(
  path.join(root, "node_modules", "sql.js-fts5", "dist", "sql-wasm.js"),
  path.join(standalone, "node_modules", "sql.js-fts5", "dist", "sql-wasm.js"),
);
copy(
  path.join(root, "node_modules", "sql.js-fts5", "package.json"),
  path.join(standalone, "node_modules", "sql.js-fts5", "package.json"),
);

// WebSocket RPC bridge: copied beside server.js and preloaded before Next's
// server is created so `/api/ws` upgrades reach src/lib/ws-server.ts.
const wsBridgeSource = path.join(root, "scripts", "mellon-ws-bridge.cjs");
const wsBridgeTarget = path.join(standalone, "mellon-ws-bridge.cjs");
copy(wsBridgeSource, wsBridgeTarget);
// Replace Next's traced pnpm link with a real directory for packaged builds.
const wsTarget = path.join(standalone, "node_modules", "ws");
if (fs.lstatSync(wsTarget, { throwIfNoEntry: false })?.isSymbolicLink()) {
  fs.unlinkSync(wsTarget);
}
copy(fs.realpathSync(path.join(root, "node_modules", "ws")), wsTarget);
const standaloneServerPath = path.join(standalone, "server.js");
const bridgeRequire = 'require("./mellon-ws-bridge.cjs");\n';
let standaloneServerSource = fs.readFileSync(standaloneServerPath, "utf8");
if (!standaloneServerSource.startsWith(bridgeRequire)) {
  standaloneServerSource = bridgeRequire + standaloneServerSource;
  fs.writeFileSync(standaloneServerPath, standaloneServerSource);
}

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
