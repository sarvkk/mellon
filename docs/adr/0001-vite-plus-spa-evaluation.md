# ADR 0001: Vite+ SPA vs. Next.js standalone for the desktop client

- **Status:** Accepted (defer migration)
- **Date:** 2026-12-23
- **Deciders:** Mellon maintainers

## Context

Mellon ships as a Next.js 15 App Router app (`output: "standalone"`) embedded in
Electron. The server half owns the functionality a plain SPA cannot:

- `/api/acp/stream` Server-Sent Events plus WebSocket RPC (`src/lib/ws-server.ts`)
- ACP v1/v2 stdio runtime pool, SQLite/FTS5 storage, secrets, diagnostics
- Loopback / Origin / `Sec-Fetch-Site` middleware with an optional session token
- Standalone packaging traced by Next into `.next/standalone`

Vite+ (the unified Vite toolchain with Rolldown, Vitest, Oxlint, and
`vite-plus` CLI) promises faster dev transforms and a single config for client
build, tests, and linting. The roadmap asked us to evaluate moving the client
to a Vite+ SPA.

## Options

1. **Replace Next.js with Vite+ SPA + a separate Node API server.** Maximal
   client build speed, but we would have to re-implement the route layer,
   middleware auth, SSE/WS upgrades, standalone tracing, and release packaging.
2. **Keep Next.js App Router; adopt Vite+ tooling incrementally.** Keep the
   integrated server/client build and standalone output. Evaluate Vite+ only
   for isolated packages (for example a future renderer-only workspace or
   Vitest test runner).
3. **Move everything to Vite+ now.** High migration risk for no user-visible
   benefit before Electron auto-update and cross-platform packaging are proven.

## Decision

Choose **option 2**. Do not migrate the Electron client to a Vite+ SPA in this
cycle.

- Next.js keeps the single-process server that Electron launches, including
  SSE, WebSocket upgrades, middleware token enforcement, and the traced
  standalone bundle.
- React Compiler (`experimental.reactCompiler: true`) and `optimizePackageImports`
  cover the main client build wins without splitting the codebase.
- Vite+ remains a candidate for a later, isolated renderer migration if
  Electron startup or dev-server iteration becomes a bottleneck.

## Consequences

- No rewrite of `/api/**`, middleware, or standalone packaging is required;
  release artifacts remain `server.js` + traced `node_modules`.
- The client stays coupled to Next's build pipeline; a future Vite+ migration
  would be a dedicated project once the server is extracted into its own
  package.
- Revisit triggers: React Compiler misses client perf targets, Next dev
  iteration becomes the primary complaint, or Next major upgrades break the
  standalone/Electron layout.
