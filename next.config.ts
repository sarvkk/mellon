import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
