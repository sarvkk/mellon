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
    // Load App Router route bundles on first request instead of synchronously
    // requiring every API route during cold standalone startup.
    preloadEntriesOnStart: false,
    // Packaged macOS apps are code-signed bundles. Keep ISR/route cache in
    // memory instead of promoting seed files into .next/server/route-cache on
    // first request, which mutates the app bundle and invalidates its seal.
    ...(process.platform === "darwin" && process.env.NODE_ENV === "production"
      ? { isrFlushToDisk: false }
      : {}),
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
