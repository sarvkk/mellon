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
  },
};

export default nextConfig;
