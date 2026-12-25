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

function copy(source, target, required = true) {
  if (!fs.existsSync(source)) {
    if (required) {
      throw new Error(`[postbuild] Required asset missing: ${path.relative(root, source)}`);
    }
    return;
  }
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
function copyDereferenced(source, target) {
  if (!fs.existsSync(source)) return;
  const realSource = fs.realpathSync(source);
  const existing = fs.lstatSync(target, { throwIfNoEntry: false });
  if (existing?.isSymbolicLink()) {
    fs.unlinkSync(target);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(realSource, target, { recursive: true, dereference: true });
  console.log(`[postbuild] ${path.relative(root, realSource)} -> ${path.relative(root, target)}`);
}

// Replace Next's traced pnpm link with a real directory for packaged builds.
copyDereferenced(
  path.join(root, "node_modules", "ws"),
  path.join(standalone, "node_modules", "ws"),
);

// @cursor/sdk is externalized for runtime require; dereference the package plus
// its installed platform binary package (@cursor/sdk-<os>-<arch>) and runtime
// dependency (@statsig/js-client) so packaged Electron builds have no broken
// pnpm symlinks or missing native helpers.
const cursorSdkLink = path.join(root, "node_modules", "@cursor", "sdk");
if (fs.existsSync(cursorSdkLink)) {
  const cursorSdkReal = fs.realpathSync(cursorSdkLink);
  copyDereferenced(cursorSdkReal, path.join(standalone, "node_modules", "@cursor", "sdk"));
  const cursorScopeDir = path.dirname(cursorSdkReal);
  for (const entry of fs.readdirSync(cursorScopeDir)) {
    if (entry === "sdk" || !entry.startsWith("sdk-")) continue;
    copyDereferenced(
      path.join(cursorScopeDir, entry),
      path.join(standalone, "node_modules", "@cursor", entry),
    );
  }
  // Resolve from each importer before flattening pnpm's isolated packages.
  // A missing dependency must fail the build, before the app is distributed.
  const sdkRequire = createRequire(path.join(cursorSdkReal, "package.json"));
  const clientRequire = createRequire(sdkRequire.resolve("@statsig/js-client"));
  for (const [name, importer] of [
    ["zod", sdkRequire],
    ["@statsig/js-client", sdkRequire],
    ["@statsig/client-core", clientRequire],
  ]) {
    copyDereferenced(
      path.dirname(importer.resolve(`${name}/package.json`)),
      path.join(standalone, "node_modules", name),
    );
  }
}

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
