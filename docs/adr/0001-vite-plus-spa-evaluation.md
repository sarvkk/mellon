# ADR 0001: Vite+ SPA vs. Next.js standalone for the desktop client

- **Status:** Accepted (defer migration)
- **Date:** 2026-12-23
- **Deciders:** Mellon maintainers

## Context

Electron runs Mellon's Next.js 15 App Router app as a standalone server
(`output: "standalone"`). Moving the client to a single-page app (SPA)
would still leave us responsible for the server and its packaging.

- `/api/acp/stream` Server-Sent Events plus WebSocket RPC (`src/lib/ws-server.ts`)
- ACP v1/v2 stdio runtime pool, SQLite/FTS5 storage, secrets, diagnostics
- Loopback / Origin / `Sec-Fetch-Site` middleware with an optional session token
- Standalone packaging traced by Next into `.next/standalone`

The roadmap called for evaluating Vite+ for the client. Vite+ combines
Rolldown, Vitest, Oxlint, and the `vite-plus` CLI. It offers one configuration
for client builds, tests, and linting, and could speed up code transforms
during development.

## Options

1. **Run a Vite+ SPA alongside a separate Node API server.** We expect the
   fastest client builds with this option. We'd have to rebuild routing,
   middleware authentication, SSE handling, WebSocket upgrades, standalone
   tracing, and release packaging.
2. **Keep Next.js App Router and evaluate Vite+ one package at a time.**
   Next.js would still build the client and server together and produce
   standalone output. We could try Vite+ in a future renderer workspace or
   use Vitest to run tests.
3. **Move everything to Vite+ now.** We see a high risk of migration problems
   and no benefit to users before we've verified Electron auto-update and
   cross-platform packaging.

## Decision

We chose option 2. The Electron client will stay on Next.js this cycle.

Electron can keep launching a single server process that handles SSE,
WebSocket upgrades, and session tokens in middleware. Next.js also traces
the dependencies for the standalone bundle. React Compiler
(`experimental.reactCompiler: true`) and `optimizePackageImports` give us
most of the client build improvements we want without splitting the codebase.

If Electron startup or the development server slows us down, we can still
evaluate Vite+ for the renderer alone.

## Consequences

We can keep `/api/**`, the middleware, and the existing packaging process.
Releases still ship `server.js` with the traced `node_modules`. The client
remains tied to the Next.js build. A future migration would be a separate
project after we extract the server into its own package.

Revisit this decision if React Compiler falls short of client performance
targets, slow Next.js development builds become the main complaint, or a
major Next.js upgrade breaks the standalone layout Electron expects.
