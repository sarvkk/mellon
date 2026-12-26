# Architecture & UI Stack

## Project Structure

```text
├── AGENTS.md                        # Workspace guide for coding and learning agents
├── LICENSE                          # MIT License
├── acp.config.json                  # Base ACP runtime definitions (user override: ~/.mellon/acp.config.json)
├── bench/                           # Cold-start benchmarks, profiler, and deterministic study replay
├── PERF_LOG.md                      # Measurements and changes after review
├── build/entitlements.mac.plist     # macOS Hardened Runtime entitlements
├── components.json                  # shadcn/ui config (style: base-nova, Base UI)
├── docs/                            # Detailed documentation + ADRs
│   └── adr/0001-vite-plus-spa-evaluation.md
├── electron/
│   ├── launch.cjs                   # Electron launcher (unsets ELECTRON_RUN_AS_NODE, Linux sandbox check)
│   ├── mac-env.cjs                  # macOS PATH/environment helper
│   ├── main.cjs                     # Electron shell (port, bounds, notifications, auto-updater, navigation guard)
│   ├── readiness.cjs                # Startup banner, HTTP fallback, and navigation checks
│   └── preload.cjs                  # contextBridge: notify, version, updater, mellon:take-clip IPC
├── public/
│   ├── brand/                       # App icon, README banner, and brand SVGs
│   └── brands/                      # Agent runtime brand SVGs (antigravity, claude, codex, copilot, opencode)
├── scripts/
│   ├── mellon-ws-bridge.cjs         # WebSocket upgrade bridge for dev/standalone servers
│   ├── package-mac.mjs              # macOS packaging helper (free ad-hoc or Developer ID signing)
│   ├── postbuild-standalone.mjs     # Copies static assets, CHANGELOG, acp.config.json, sql.js-fts5, ws bridge, electron-updater bundle
│   ├── release-plan.mjs             # Selects the next semantic-release version before matrix builds
│   ├── release-notes.mjs            # Uses prepared CHANGELOG.md entry or generates notes from commits
│   ├── release-prepare.mjs          # semantic-release prepare hook (skips rebuild when MELLON_PREBUILT=1)
│   ├── restore-workspace.mjs        # Restores a SQLite workspace backup (`pnpm restore:workspace`)
│   ├── transfer-workspace.mjs       # Exports/imports portable workspace archives (`pnpm transfer:workspace`)
│   ├── prune-checkpoints.mjs        # Lists/prunes unlinked old git checkpoints (`pnpm prune:checkpoints`)
│   ├── dev-replay-agent.mjs         # Deterministic ACP replay agent used by E2E tests
│   ├── profile-metrics.mjs          # Startup/response/turn/RSS perf probe (`pnpm perf`)
│   ├── smoke-electron.mjs           # Packaged Electron smoke test (`pnpm smoke:electron`)
│   ├── smoke-packaged-mac.mjs       # Packaged macOS smoke test (`pnpm smoke:mac`)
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
    │   │   ├── fonts/               # system + uploaded font catalog, binaries, and @font-face CSS
    │   │   ├── media/               # allowlisted local raster image streaming
    │   │   ├── profile/             # learner profile persistence
    │   │   ├── workspace/           # SQLite workspace snapshot GET/PUT/PATCH
    │   │   ├── secrets/             # masked provider key status + save/delete
    │   │   ├── diagnostics/         # snapshot + copyable text
    │   │   ├── search/              # FTS5 + notes + concepts unified search (POST/GET)
    │   │   ├── mcp/                 # MCP JSON-RPC passthrough gateway
    │   │   ├── knowledge-graph/     # concept graph GET/POST (reconciled against SQLite)
    │   │   ├── labs/                # Python venv discovery (`GET /api/labs/venvs`) & referee (`POST /api/labs/run`)
    │   │   ├── calibration/         # epistemic calibration score, buckets, and blind spots
    │   │   ├── flights/             # isolated git-worktree Flight Simulator (scan, start, check, abort)
    │   │   ├── review/              # project-scoped FSRS + FIRe triage (GET /triage) and grading (POST /grade)
    │   │   ├── packs/               # built-in & custom .mellon-pack.json CRUD
    │   │   ├── captures/            # quick capture inbox CRUD
    │   │   ├── reader/              # server-side file search, 25 MB PDF upload, & URL section loader
    │   │   └── release/             # Offline changelog + optional GitHub update check
    │   ├── micro-drill/             # Standalone compact 60s recall & capture popover route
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
    │   ├── acp/                     # protocol, binaries, runtime pool, grok-sdk-runtime, registry, v2-events, resources, wsl, usage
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
    │   ├── fonts-server.ts          # System font discovery (fc-list) + uploaded font validation/storage
    │   ├── local-media.ts / local-media-server.ts # Allowlisted local image resolution and streaming
    │   ├── theme-presets.ts         # Shared light/dark preset palettes and CSS generation
    │   ├── notes.ts                 # Study notes directory helpers
    │   ├── wire.ts / wire-version.ts# Zod request/response schemas and workspace RPC version
    │   ├── store-schema.ts          # Versioned JSON store schemas/migrations
    │   ├── project-registry.ts      # Server-side ~/.mellon/projects.json allowlist
    │   ├── track-export.ts          # Markdown track export helpers
    │   ├── fsrs.ts                  # Pure FSRS v5, FIRe propagation, and backlog triage engine
    │   ├── knowledge-graph-store.ts # Authoritative SQLite + atomic JSON mirror persistence
    │   ├── learner-memory.ts        # Closed-loop KG-RAG prompt retrieval & epistemic calibration stats
    │   ├── flight-sim.ts            # Ephemeral git-worktree Sabotage, Reconstruction & Red-Team engine
    │   ├── study-packs.ts / study-packs-store.ts # .mellon-pack.json schema, built-ins, SQLite store
    │   ├── scar-tissue.ts           # Generational Crucible lineage extraction and SVG renderer
    │   ├── quick-captures-store.ts  # SQLite quick capture inbox store
    │   ├── mnemonic-reader.ts       # Sectioning, arXiv HTML normalization, AI export audit
    │   ├── reader-checkpoint.ts     # Grounded, gap-free Reader checkpoint pass verification
    │   ├── track-context.ts         # Derived continuation context from saved turns and drafts
    │   ├── review-batch.ts          # Resumable Micro-Drill review batch progress helpers
    │   ├── learning-insights.ts     # Weekly evidence, delayed transfer, recurring gaps, local counts
    │   ├── url-nav-state.ts         # Allowlisted enum-only URL navigation state
    │   ├── perf-metrics.ts          # Local Performance API marks & `window.__mellonPerf` snapshot
    │   ├── python-referee.ts        # Local Python 3 referee runner for `mellon-lab` Python challenges
    │   └── interactive-labs.ts      # TODO(human) parser, hint gating, sandboxed micro-sim & referee iframe builders
    └── types/sql.js-fts5.d.ts       # Type shim for the FTS5-enabled wasm build
```

## Startup and the first prompt

Electron starts the standalone Next.js server after it acquires the single-instance lock.
It creates a hidden window while the server starts and the session cookie is set.
The launcher recognizes a split `Ready in` message and checks the loopback socket.
If the message is missing after 1.5 seconds, it checks the HTTP response instead.
The window, tray, and shortcuts wait for both the server and cookie before navigating.

On the server, `src/instrumentation.ts` schedules SQLite initialization and binary
discovery. Neither startup nor `GET /api/acp/status` creates an ACP session.
The client uses cached model options only when the agent and directory match.
On a cold start it requests `/api/acp/models` for the active directory.

The first track can adopt the idle probe runtime for that agent and directory.
A saved session takes priority over the unused probe session. Concurrent model
requests share the pending probe, including the 350 ms wait for agents that send
model options after `session/new`. The Inspector replays buffered setup frames
once before displaying live replies.

After the first paint, the workspace preloads the turn list, Markdown, and math
renderers during idle time. It requests `/api/fonts/css` when a custom reading
font is active at launch or when the user selects one in **Appearance**.

See the [performance log](../PERF_LOG.md) for the benchmark environment and results.

## Data Layer

Mellon uses `node:sqlite` when available (Electron 45 or Node >= 22.5). On
older Node hosts it uses `sql.js-fts5`, a WebAssembly build with FTS5 support.
The standalone bundle includes `sql-wasm.wasm`.

Schema v4 stores workspace data in the normalized `tracks`, `turns`, `drafts`,
`turn_receipts`, and `app_state` tables, alongside `knowledge_concepts`,
`knowledge_edges`, `recall_prompts`, `quick_captures`, and `study_packs`.
Mellon backs up the database before migrations and runs them in order.

The `search_fts` virtual table uses FTS5 with `unicode61 remove_diacritics 2`.
Both `writeWorkspace` and the legacy importer update the index in the same
transaction as the workspace data. Only changed tracks and turns need new
index entries. If Mellon can't create the FTS5 table, the workspace stays
available and search falls back to LIKE.

## Security Boundaries

- `src/middleware.ts` checks every `/api/*` request. It requires a loopback
  `Host` unless the client supplies a valid session token, checks that
  `Origin` matches the request origin, and rejects a `Sec-Fetch-Site` value of
  `cross-site`. Setting `MELLON_SESSION_TOKEN` makes the token mandatory.
  Visiting `/?token=...` sets an HttpOnly cookie and redirects to `/`.
- `src/lib/secrets.ts` adds provider keys to outgoing requests on the server.
  Mellon stores keys in the OS keychain or an encrypted file and removes
  legacy keys from localStorage after migration.
- Project file tools check that paths stay within registered projects.
  `web_fetch` blocks requests and redirects to private addresses.
- `/api/media` resolves symlinks and serves raster images only from allowlisted
  workspace, project, and agent artifact roots (25 MiB cap, `nosniff`).
  `/api/fonts` checks font magic bytes before accepting uploads (10 MiB cap).
- Electron denies Chromium permission requests and blocks top-level
  navigation outside the local origin in both the main window and the tray
  micro-drill popover.
- Interactive micro-simulations (`mellon-sim`) and JS/TS Crucible referees
  (`mellon-lab`) execute inside `<iframe sandbox="allow-scripts">` with strict
  `default-src 'none'; script-src 'unsafe-inline'` CSP (no `'unsafe-eval'`, no
  network, no storage, no parent DOM access) and a 2-second execution timeout.
- Python `mellon-lab` referees execute locally through `POST /api/labs/run`
  (`src/lib/python-referee.ts`) behind the `/api/*` loopback/origin/token guard,
  with isolated interpreter flags (`-I -B`), temp working directory, an isolated
  result channel (`fd 3` pipe on Unix, separate random-named directory on
  Windows), `RLIMIT_CPU`/`RLIMIT_FSIZE`/`RLIMIT_AS`/`RLIMIT_NPROC` limits, and
  process-group `SIGKILL` on timeout/exit.
- `DELETE /api/projects/notes` validates the project path against
  `~/.mellon/projects.json`, rejects traversal/non-`.md`/symlink targets, and
  removes deleted notes from the FTS5 index.
- `/api/reader/load` supports server-side project file search (`query`,
  `pdfOnly`, `limit`, scanning up to 10,000 entries), `multipart/form-data`
  local PDF uploads (up to 25 MB, extracted via a temporary file removed in
  `finally`), validates file paths against `~/.mellon/projects.json` with
  symlink-escape checks, blocks loopback/private/RFC1918/IPv4-embedded IPv6
  hosts for URLs, and fails closed if DNS lookup fails.
- Search uses `POST /api/search`, Electron clipboard captures hand off via the
  sender-checked `mellon:take-clip` IPC (restricted to `microDrillWindow`),
  and URL navigation state (`src/lib/url-nav-state.ts`) allows only static
  enums (`panel`, `packDifficulty`, `graphView`, `graphMastery`, `graphScope`)
  so local paths, search queries, and prompts never appear in URLs.
- Local telemetry stays on-device: `src/lib/perf-metrics.ts` records perceived
  startup/readiness/answer/reopen timings via the Performance API and
  `window.__mellonPerf`, and `src/lib/learning-insights.ts` stores aggregate
  UTC-day counts in `localStorage` (`mellon-learning-counts:v1`).
- `/api/flights/*` validates project paths against `~/.mellon/projects.json`,
  isolates drills inside detached worktrees under `os.tmpdir()/mellon-flights/`,
  enforces 60-second test timeouts, unlinks the `node_modules` symlink before
  pruning worktrees, and redacts sabotage details while a flight is active.
- The MCP gateway uses the same API middleware, defaults to read-only
  `plan` mode, and checks `cwd` against the project registry.

## UI Stack

Mellon uses Next.js 15 (App Router), React 19 with React Compiler
(`experimental.reactCompiler`), TypeScript, Tailwind CSS v4, and Electron.
See [AGENTS.md](../AGENTS.md) and `.agents/skills/react-ui-stack/SKILL.md`
for conventions.

- **Primitives** use Base UI (`@base-ui/react`) through shadcn `base-nova`. Compose components with the `render` prop. Avoid Radix and Vaul.
- **Rendering and motion** use `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight`, `motion`, `@number-flow/react`, `cmdk`, `sonner`, and `lucide-react`.
- **Search** runs through the `cmdk` command palette, which debounces requests to `/api/search`.
- **Desktop updates** use an IPC bridge between the Electron shell and `electron-updater`. The renderer code lives in `src/lib/desktop-*.ts`.
- **Packaging** targets Linux (AppImage/deb), macOS (dmg/zip), and Windows (NSIS) in `electron-builder.yml`. The `output: "standalone"` setting keeps the production server self-contained.

The [Vite+ SPA evaluation](adr/0001-vite-plus-spa-evaluation.md) explains why
the maintainers deferred moving the client off Next.js.