import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained production bundle: `.next/standalone/server.js` plus traced
  // node_modules. The Electron shell and the release artifacts both launch it.
  output: "standalone",
  // Isolate dev (Turbopack) from production `next build` so running a build never wipes dev manifests.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  turbopack: {
    root: path.resolve(__dirname),
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "motion"],
    reactCompiler: true,
  },
  // Keep sql.js-fts5 and @cursor/sdk external so the standalone server requires
  // the on-disk packages (wasm / native platform binaries) at runtime.
  serverExternalPackages: ["sql.js-fts5", "sql.js", "ws", "@cursor/sdk"],
  // sql.js-fts5 loads its wasm binary at runtime when running on Node < 22.5
  // (e.g. Node 20 dev hosts); make sure standalone tracing ships it.
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/sql.js-fts5/dist/sql-wasm.wasm",
      "./node_modules/sql.js-fts5/dist/sql-wasm.js",
      "./acp.config.json",
    ],
  },
};

export default nextConfig;
