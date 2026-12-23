# Architecture & UI Stack

## Project Structure

```text
├── AGENTS.md                        # Workspace guide for coding and learning agents
├── LICENSE                          # MIT License
├── acp.config.json                  # Base ACP runtime definitions (user override: ~/.mellon/acp.config.json)
├── build/entitlements.mac.plist     # macOS Hardened Runtime entitlements
├── components.json                  # shadcn/ui config (style: base-nova, Base UI)
├── docs/                            # Detailed documentation + ADRs
│   └── adr/0001-vite-plus-spa-evaluation.md
├── electron/
│   ├── launch.cjs                   # Electron launcher (unsets ELECTRON_RUN_AS_NODE, Linux sandbox check)
│   ├── main.cjs                     # Electron shell (port, bounds, notifications, auto-updater, navigation guard)
│   └── preload.cjs                  # contextBridge: notify, version, updater IPC
├── public/brand/                    # App icon, README banner, and skill badges
├── scripts/
│   ├── postbuild-standalone.mjs     # Copies static assets, CHANGELOG, acp.config.json, sql.js-fts5, ws bridge
│   ├── release-prepare.mjs          # semantic-release prepare hook (skips rebuild when MELLON_PREBUILT=1)
│   ├── dev-replay-agent.mjs         # Deterministic ACP replay agent used by E2E tests
│   ├── profile-metrics.mjs          # Startup/response/turn/RSS perf probe (`pnpm perf`)
│   ├── smoke-electron.mjs           # Packaged Electron smoke test (`pnpm smoke:electron`)
│   └── run-tests.mjs                # Unit test runner (esbuild + node:test)
├── tests/                           # Unit tests + Playwright E2E (`tests/e2e`, `pnpm test:e2e`)
├── .agents/skills/                  # Study skills + UI/copywriting skills
└── src/
    ├── middleware.ts                # Loopback Host, same-origin, Sec-Fetch-Site, pairing/session token guard
    ├── instrumentation.ts           # Logger bootstrap + startup maintenance
    ├── app/
    │   ├── api/
    │   │   ├── acp/                 # status, models, stream, permission, usage, abort, turns, agents, resources
    │   │   ├── projects/            # browse, inspect, mkdir, notes, tracks, checkpoints
    │   │   ├── secrets/             # masked provider key status + save/delete
    │   │   ├── diagnostics/         # snapshot + copyable text
    │   │   ├── search/              # FTS5 + notes + concepts unified search
    │   │   ├── mcp/                 # MCP JSON-RPC passthrough gateway
    │   │   ├── knowledge-graph/     # concept graph GET/POST
    │   │   └── release/             # Offline changelog + optional GitHub update check
    │   ├── globals.css              # Tailwind v4 tokens, theme palettes, KaTeX & hljs styles
    │   ├── icon.png                 # App favicon
    │   ├── layout.tsx               # Root layout, theme init script, TooltipProvider, Sonner
    │   └── page.tsx                 # Main workspace
    ├── components/
    │   ├── beautiful-ui/            # PromptBar, SidebarNav, StreamingAnswer, ApprovalCard, ToolChips, ThinkingTrace, etc.
    │   ├── effects/                 # Restrained motion helpers
    │   ├── harness/                 # Onboarding, pickers, knowledge graph, notes, settings panels, inspector
    │   └── ui/                      # shadcn/ui components on @base-ui/react
    ├── lib/
    │   ├── acp/                     # protocol, binaries, runtime pool, registry, v2-events, resources, wsl, usage
    │   ├── llm/                     # providers.ts (browser-safe) + server-only tools.ts
    │   ├── auth.ts                  # Session token/cookie/header extraction + loopback checks
    │   ├── local-db.ts              # SQLite driver (node:sqlite or sql.js-fts5) + schema migrations
    │   ├── workspace-store.ts       # Tracks/turns/drafts persistence + incremental FTS sync
    │   ├── search-fts.ts / search.ts# FTS5 sync/query (LIKE fallback), notes + concept search
    │   ├── secrets.ts               # OS keychain or AES-256-GCM encrypted file store
    │   ├── logger.ts / diagnostics.ts# Rolling logs + ring buffer + diagnostics snapshot
    │   ├── mcp-server.ts            # Pure MCP JSON-RPC 2.0 handler wrapping HTTP tools
    │   ├── desktop-bridge.ts / desktop-updater.ts / desktop-notifications.ts
    │   ├── ws-server.ts             # WebSocket RPC bridge
    │   ├── backup.ts / fs-atomic.ts # Atomic writes, backups, startup maintenance
    │   ├── store-schema.ts          # Versioned JSON store schemas/migrations
    │   ├── project-registry.ts      # Server-side ~/.mellon/projects.json allowlist
    │   └── track-export.ts          # Markdown track export helpers
    └── types/sql.js-fts5.d.ts       # Type shim for the FTS5-enabled wasm build
```

## Data Layer

- **SQLite:** runs on `node:sqlite` when available (Electron 45 / Node >= 22.5)
  and falls back to the bundled FTS5-enabled `sql.js-fts5` wasm build on older
  Node hosts (with `sql-wasm.wasm` shipped in standalone output).
- **Schema v2:** normalized `tracks`, `turns`, `drafts`, `app_state` tables plus a
  `search_fts` FTS5 virtual table (`unicode61 remove_diacritics 2`). Migrations
  run sequentially with pre-migration backups; FTS5 creation failure degrades
  search to LIKE without blocking workspace use.
- **Search sync:** `writeWorkspace` and legacy import update FTS rows for only
  changed tracks/turns inside the same SQLite transaction.

## Security Boundaries

- `src/middleware.ts` guards every `/api/*` route: loopback `Host` unless a
  valid session token is supplied, same-origin `Origin`, `Sec-Fetch-Site` not
  `cross-site`, and token enforcement when `MELLON_SESSION_TOKEN` is set.
  `/?token=...` bootstraps an httpOnly cookie and redirects to `/`.
- Provider API keys live server-side (OS keychain or encrypted file) and are
  hydrated into requests by `src/lib/secrets.ts`; legacy localStorage keys are
  migrated and removed.
- Project file tools validate containment against the server project registry;
  `web_fetch` blocks private addresses/redirects; Electron denies Chromium
  permissions and blocks top-level navigation off the local origin.
- MCP gateway and all API routes inherit the same middleware guard; the gateway
  defaults to read-only `plan` mode and validates `cwd` against registered
  projects.

## UI Stack

Built with **Next.js 15 (App Router)**, **React 19** with **React Compiler**
(`experimental.reactCompiler`), **TypeScript**, **Tailwind CSS v4**, and
**Electron**. See [AGENTS.md](../AGENTS.md) and
`.agents/skills/react-ui-stack/SKILL.md` for conventions.

- **Primitives:** Base UI (`@base-ui/react`) via shadcn `base-nova` (`render` prop, no Radix or Vaul).
- **Rendering & motion:** `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight`, `motion`, `@number-flow/react`, `cmdk`, `sonner`, `lucide-react`.
- **Search:** `cmdk` command palette backed by debounced `/api/search`.
- **Desktop:** Electron shell + `electron-updater` IPC bridge; renderer code in `src/lib/desktop-*.ts`.
- **Packaging:** `electron-builder.yml` targets Linux (AppImage/deb), macOS (dmg/zip), and Windows (NSIS); `output: "standalone"` keeps the production server self-contained.
- **ADR:** [Vite+ SPA evaluation](adr/0001-vite-plus-spa-evaluation.md) — migrating the client off Next.js is deferred.
