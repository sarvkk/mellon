# Mellon Startup & ACP Initialization Performance Log

## Changes after review

The original results below describe commit `1a5abaf`. Cold startup now warms SQLite and discovers binaries. Only a request for a selected agent and directory starts a session. A cold browser therefore makes a models request. Status can still supply completed model options for a matching warm directory. This supersedes the original claims about eliminating the cold models request and launching an agent during server boot.

A local Linux x64 check on Node 20.20.2 with the deterministic replay agent recorded these medians over 10 cold runs per suite. The machine and Node version differ from the original baseline, so these numbers cannot establish a relative speedup.

| Suite | Metric | Median |
|---|---|---:|
| Server | Cold models request | 50.3 ms |
| Server | Spawn to first delta | 914.1 ms |
| Server | ACP child count | 1 |
| Web | Navigation to model picker ready | 489.6 ms |
| Web | Prompt to first rendered answer | 211.1 ms |
| Web | Spawn to first rendered answer | 1611.2 ms |

## Original benchmark environment

**Environment:** Linux x86_64 (4 vCPUs, 15 GiB RAM), Node `v22.23.5`, pnpm `12.16.1`, Next.js `15.5.31`, Electron `45.8.2`, Chromium `158.0.8127.36` (headless) / `xvfb-run` (Electron).  
**Benchmark harness:** `node bench/startup-acp.mjs --runs=10` (10 fresh cold runs per suite, isolated `MELLON_HOME`, deterministic ACP v1 agent `scripts/dev-replay-agent.mjs --delay-ms=0`).  
**Correctness gate:** `pnpm test` + `pnpm typecheck` + `pnpm lint` + `pnpm build` + `node bench/verify-study-session.mjs` (exact match across `/explain`, `/plan`, `/feynman`, `/quiz`, `/code` — 63 ACP v1 wire frames, SSE state transitions, and rendered DOM/KaTeX).

---

## Baseline (Commit `c7dbbbb`)

### 10-Run Cold Metrics

| Suite | Metric | Median | p95 | IQR | Min – Max |
|---|---|---:|---:|---:|---:|
| Server | `serverReadyMs` (spawn → HTTP 200 `/`) | **1754.2 ms** | 1805.6 ms | 36.3 ms | 1716.3 – 1809.4 ms |
| Server | `acpStatusMs` (cold boot APIs + `/api/acp/status`) | **171.3 ms** | 184.6 ms | 15.1 ms | 152.5 – 185.7 ms |
| Server | `acpProbeMs` (cold `/api/acp/models` handshake) | **85.8 ms** | 91.1 ms | 3.7 ms | 74.3 – 91.8 ms |
| Server | `serverToReadyToStreamMs` (spawn → ready-to-stream) | **2009.5 ms** | 2072.5 ms | 40.7 ms | 1974.8 – 2081.6 ms |
| Server | `firstTurnTtftMs` (cold `/api/acp/stream` → first `delta`) | **115.3 ms** | 136.7 ms | 15.5 ms | 103.8 – 146.6 ms |
| Server | `firstTurnTotalMs` (cold `/api/acp/stream` → `done`) | **115.8 ms** | 136.9 ms | 15.5 ms | 103.9 – 146.8 ms |
| Server | `serverToFirstDeltaMs` (spawn → first streamed delta) | **2119.7 ms** | 2205.6 ms | 48.1 ms | 2080.4 – 2228.2 ms |
| Web | `webPageNavToInteractiveMs` (goto → PromptBar visible) | **394.7 ms** | 431.9 ms | 26.5 ms | 371.5 – 440.5 ms |
| Web | `webBootToInteractiveMs` (server spawn → interactive) | **2393.2 ms** | 2511.9 ms | 85.7 ms | 2321.6 – 2513.1 ms |
| Web | `webPageNavToAcpReadyMs` (goto → model picker populated) | **709.5 ms** | 738.4 ms | 54.6 ms | 656.1 – 738.7 ms |
| Web | `webBootToAcpReadyMs` (server spawn → ACP ready) | **2716.2 ms** | 2814.4 ms | 100.8 ms | 2620.9 – 2830.4 ms |
| Web | `webPromptToFirstRenderMs` (Enter → `<h3>` in DOM) | **973.5 ms** | 1000.1 ms | 34.4 ms | 946.5 – 1000.6 ms |
| Web | `webBootToFirstAnswerMs` (server spawn → first rendered answer) | **3700.5 ms** | 3836.4 ms | 124.7 ms | 3598.3 – 3848.9 ms |
| Electron | `electronServerReadyLogMs` (launch → Next `Ready in`) | **1133.5 ms** | 1194.6 ms | 48.4 ms | 1116.2 – 1209.2 ms |
| Electron | `electronWindowReadyMs` (launch → `window-ready`) | **2236.0 ms** | 2307.4 ms | 61.0 ms | 2169.4 – 2320.6 ms |

### Baseline Memory (Peak RSS / Heap, 10-run median)

| Process | Peak RSS (`VmHWM`) | Heap Used | Notes |
|---|---:|---:|---|
| Bridge / Standalone Next Server | **189.4 MB** (web: 191.1 MB) | **92.3 MB** | Loads `@cursor/sdk` + all 35 routes on boot |
| ACP Agent Children | **51.0 MB** | — | **2 live processes** (idle `__probe__` + track runtime) |
| Electron Main | **170.5 MB** | — | |
| Electron Renderer | **135.9 MB** | 17.3 MB (Chrome JS heap) | |

### Baseline Profile Breakdown (`bench/profile-startup.mjs` + Electron/Web traces)

1. **Standalone server boot (`1754 ms`, event-loop max stall `1029.2 ms`)**:
   - Next.js 15 defaults `experimental.preloadEntriesOnStart: true`, which synchronously `require()`s all 35 API route bundles during cold start (`loadComponentsImpl` 434.5 ms, `requirePage` 359.4 ms, `webpack-runtime.js` 1007.7 ms, `wrapSafe` 344.1 ms, GC 180.5 ms), blocking the event loop for **1,029 ms** between `Ready in 608ms` (`t=978ms`) and the first HTTP 200 on `/` (`t=2058ms`).
   - `src/instrumentation.ts` eagerly imports `ws-server.ts` → `turn-service.ts` → `manager.ts` → `grok-sdk-runtime.ts` → **`@cursor/sdk/dist/esm/index.js`** (`462.5 ms` CPU + `148 ms` ESM compile + protobufs) during server boot even when Grok is never used.
2. **Cold `/api/acp/status` (`171.3 ms`)**:
   - Spawns `which` subprocesses for CLI candidates, runs `<bin> --version` subprocess, imports `@cursor/sdk` and runs `Cursor.auth.status()`, and probes loopback Ollama/llama.cpp.
3. **Cold ACP handshake (`85.8 ms`) + First turn TTFT (`115.3 ms`)**:
   - `probeAcpSessionInfo` pools a runtime under `[agentId, cwd, undefined]`, whereas `runLiveAcpPrompt` pools under `[agentId, cwd, trackId]`. Consequently, the first prompt **spawns a second ACP child process** (`+70 ms` spawn + `initialize` + `session/new` vs `16.4 ms` for the actual `session/prompt` → `done`) and leaks an idle probe process (`2` processes, `51 MB` RSS).
4. **Web first prompt → first rendered answer (`973.5 ms`)**:
   - Three-stage sequential JS chunk waterfall after Enter is pressed: `TurnList` (`+123 ms`) → `MarkdownRenderer` + `rehype-highlight` (`+87 ms`, 308 KB chunk) → `MathMarkdownBlock` + `katex` (`+275 ms`, 259 KB chunk), plus the duplicate ACP spawn (`+115 ms`).
5. **Electron cold launch (`2236.0 ms`)**:
   - `+0 → +490 ms`: `xvfb-run` + `launch.cjs` + Electron Chromium boot to `app.whenReady()`.
   - `+490 → +1227 ms`: `startNextServer` only starts *after* `app.whenReady()` (zero overlap with Electron boot!).
   - `+1227 → +1999 ms`: `waitForServer` stalls on Next.js `preloadEntriesOnStart` freeze + polls every **350 ms**.
   - `+1999 → +2276 ms`: `createWindow` + `loadURL` + `did-finish-load` only starts after `waitForServer` finishes.

### Speedup Ceiling Analysis
- **Irreducible external floors** (within Next.js 15 standalone + Electron 45 + stdio Node ACP child):
  - Node + Next.js 15 standalone minimal server boot: ~200–300 ms.
  - Electron 45 binary cold boot to `app.whenReady()` + Chromium renderer init: ~450–600 ms.
  - Spawning a Node-based local ACP v1 child process (`spawn` + `initialize`): ~45–60 ms (unless pre-warmed asynchronously during boot!).
- **Achievable within current architecture**:
  - ACP init + first-turn streaming (`acpStatus` + `acpProbe` + `firstTurnTtft`): **8–18x faster** (via lazy `@cursor/sdk`, pure-JS `PATH` lookup, warm probe-runtime adoption, and non-blocking pre-warm).
  - Web prompt → first render (`webPromptToFirstRenderMs`): **8–15x faster** (via eliminating the 3-stage chunk waterfall + adopting warm ACP runtime).
  - Full cold server boot (`serverReadyMs` / `serverToReadyToStreamMs`): **4–6x faster** (down toward the ~250–350 ms Next.js standalone floor).
  - Full Electron cold boot (`electronWindowReadyMs`): **2.5–3.5x faster** (down toward the ~600–800 ms Electron+Chromium floor).
- **Architectural changes required for 10x–20x on full Electron cold boot (<225 ms)**:
  - Replacing Next.js standalone child server with an in-process static SPA + lightweight `node:http`/`ws` server inside Electron main, or moving off Electron to a native webview shell (e.g., Tauri) + V8 compile cache (`NODE_COMPILE_CACHE`).

---

## Optimization Attempts

### Attempt 1 — Disable eager Next.js route preloading (`experimental.preloadEntriesOnStart: false`)
- **Hypothesis:** Next.js 15 defaults `preloadEntriesOnStart: true`, synchronously loading all 35 API route bundles before answering the first request (`elMaxMs: 1029 ms`). Disabling it shifts non-startup routes to on-demand loading.
- **Change:** Set `experimental.preloadEntriesOnStart: false` in `next.config.ts`.
- **Before → After (10-run median / IQR):**
  - `serverReadyMs`: `1754.2 ms (IQR 36.3)` → **`1434.4 ms (IQR 71.3)`** (`-319.8 ms`, `1.22x`)
  - `serverToReadyToStreamMs`: `2009.5 ms (IQR 40.7)` → **`1790.2 ms (IQR 68.1)`** (`-219.3 ms`)
  - `webBootToInteractiveMs`: `2393.2 ms (IQR 85.7)` → **`2068.1 ms (IQR 77.0)`** (`-325.1 ms`)
  - `webBootToAcpReadyMs`: `2716.2 ms (IQR 100.8)` → **`2432.8 ms (IQR 79.8)`** (`-283.4 ms`)
  - `webBootToFirstAnswerMs`: `3700.5 ms (IQR 124.7)` → **`3440.1 ms (IQR 81.5)`** (`-260.4 ms`)
  - `electronWindowReadyMs`: `2236.0 ms (IQR 61.0)` → **`2053.0 ms (IQR 104.2)`** (`-183.0 ms`)
  - Memory (bridge RSS / heap): `189.4 MB / 92.3 MB` → **`178.9 MB / 79.0 MB`** (`-10.5 MB` RSS, `-13.3 MB` heap)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs` all PASS.
- **Decision:** **KEPT** (significant median gains across every cold-start metric + lower RSS/heap).

### Attempt 2 — Lazy-load `@cursor/sdk` in `src/lib/acp/grok-sdk-runtime.ts`
- **Hypothesis:** `@cursor/sdk` (3.76 MB minified + protobufs) was statically imported by `grok-sdk-runtime.ts` (pulled into `instrumentation.ts` → `ws-server.ts` → `turn-service.ts` → `manager.ts` and `binaries.ts`), consuming ~670 ms CPU and >60 MB RSS on cold boot even when Grok is unused. Checking `~/.cursor/sdk/auth.json` existence before dynamic import preserves exact `Cursor.auth.status()` behavior when signed in.
- **Change:** Replaced static `import { Agent, Cursor } from "@cursor/sdk"` with type-only imports + cached dynamic `loadCursorSdk()`, and guarded `probeGrokSdkBinaryStatus()` on `fs.existsSync(~/.cursor/sdk/auth.json)` when no API key env var is set.
- **Before → After (10-run median / IQR):**
  - `serverReadyMs`: `1434.4 ms (IQR 71.3)` → **`930.7 ms (IQR 30.7)`** (`-503.7 ms`; `1.89x` vs baseline)
  - `serverToReadyToStreamMs`: `1790.2 ms (IQR 68.1)` → **`1232.9 ms (IQR 43.0)`** (`-557.3 ms`; `1.63x` vs baseline)
  - `webBootToInteractiveMs`: `2068.1 ms (IQR 77.0)` → **`1541.9 ms (IQR 58.9)`** (`-526.2 ms`)
  - `webBootToAcpReadyMs`: `2432.8 ms (IQR 79.8)` → **`1877.8 ms (IQR 79.4)`** (`-555.0 ms`)
  - `webBootToFirstAnswerMs`: `3440.1 ms (IQR 81.5)` → **`2878.3 ms (IQR 79.4)`** (`-561.8 ms`)
  - `electronWindowReadyMs`: `2053.0 ms (IQR 104.2)` → **`1580.7 ms (IQR 68.8)`** (`-472.3 ms`; `1.41x` vs baseline)
  - Memory (bridge RSS / heap): `178.9 MB / 79.0 MB` → **`116.1 MB / 50.4 MB`** (`-62.8 MB` RSS, `-28.6 MB` heap)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs` all PASS.
- **Decision:** **KEPT** (massive latency and memory reduction across all suites).

### Attempt 3 — Defer `ws-server` in `src/instrumentation.ts` + lazy-load `sql.js-fts5` in `src/lib/local-db.ts`
- **Hypothesis:** Deferring `ws-server` until the first `/api/ws` upgrade and lazy-loading `sql.js-fts5` would shave 200–350 ms off `serverReadyMs`.
- **Change:** Replaced eager `import("./lib/ws-server")` in `src/instrumentation.ts` with a lazy upgrade stub, updated `installWsRpcServer()` guard, and dynamically imported `sql.js-fts5` inside `getSqlJsModule()`.
- **Before → After (10-run median / IQR):**
  - `serverReadyMs`: `930.7 ms (IQR 30.7)` → `918.3 ms (IQR 23.8)` (`-12.4 ms`, within noise)
  - `serverToReadyToStreamMs`: `1232.9 ms (IQR 43.0)` → `1254.2 ms (IQR 40.5)` (`+21.3 ms` regression)
  - `webBootToAcpReadyMs`: `1877.8 ms (IQR 79.4)` → `2016.8 ms (IQR 56.9)` (`+139.0 ms` regression — lazy WS load contended with `/api/acp/status`)
  - `webBootToFirstAnswerMs`: `2878.3 ms (IQR 79.4)` → `3011.9 ms (IQR 96.0)` (`+133.6 ms` regression)
  - `electronWindowReadyMs`: `1580.7 ms (IQR 68.8)` → `1558.9 ms (IQR 36.4)` (`-21.8 ms`, within noise)
  - Memory (bridge RSS): `116.1 MB` → `104.9 MB` (`-11.2 MB` from skipping `sql.js-fts5` on server-only run)
- **Correctness:** All checks passed.
- **Decision:** **REVERTED** — `serverReadyMs` gain was inside noise (`-12 ms`) while web boot-to-ACP-ready regressed by `+139 ms` because the deferred `ws-server` module load moved onto the browser's first-request critical path.

### Attempt 4 — Warm ACP probe runtime adoption & untouched session rebinding (`src/lib/acp/acp-runtime.ts`, `src/lib/acp/session-manager.ts`)
- **Hypothesis:** `probeAcpSessionInfo` pooled an ACP process under `[agentId, cwd, undefined]`, then `runLiveAcpPrompt` spawned a second process under `[agentId, cwd, trackId]`, wasting ~65–70 ms on the first turn and leaking an idle probe child (`2` processes, `51 MB` RSS). Adopting the idle probe runtime and rebinding its untouched `__probe__` session (while replaying its genuine handshake wire frames to the adopting track's ACP Inspector once) eliminates the duplicate spawn/handshake and halves ACP child memory.
- **Change:** Added `adoptProbeSession()` and `hasNonProbeSessions()` to `AcpSessionManager`; promoted idle warm probe runtimes to the first real track in `getPersistentAcpRuntime()` and coalesced in-flight probe session creation in `PersistentAcpRuntime.ensureSession()`.
- **Before (Attempt 2) → After (10-run median / IQR):**
  - `firstTurnTtftMs`: `120.1 ms (IQR 3.1)` → **`56.0 ms (IQR 7.0)`** (`-64.1 ms`, **`2.14x`**)
  - `firstTurnTotalMs`: `120.3 ms (IQR 3.2)` → **`56.2 ms (IQR 7.0)`** (`-64.1 ms`, **`2.14x`**)
  - `acpChildCount`: `2` → **`1`**
  - `acpChildrenPeakRssMb`: `51.0 MB` → **`25.6 MB`** (**`-25.4 MB` / `-50%`**)
  - `webPromptToFirstRenderMs`: `966.2 ms (min 951.2)` → `963.1 ms (min 541.2, IQR 402.5)` (bimodal — exposed chunk/debounce stall on web)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, and exact `bench/verify-study-session.mjs` (all 5 modes, 63 ACP v1 wire frames, rendered DOM) all PASS without modifying any golden fixture.
- **Decision:** **KEPT** (`2.14x` faster first-turn TTFT and 50% less ACP child memory).

### Attempt 5 — Overlap Electron boot with Next.js standalone server startup + instant readiness signaling (`electron/main.cjs`)
- **Hypothesis:** `electron/main.cjs` waited for `app.whenReady()` (~450 ms) before spawning `.next/standalone/server.js`, polled `GET /` every 350 ms in `waitForServer()`, and only called `createWindow()` after `waitForServer()` returned. Starting port allocation + server spawn immediately after `requestSingleInstanceLock()`, signaling readiness directly from Next's `Ready in` stdout + loopback connect, and pre-creating the hidden `BrowserWindow` during `app.whenReady()` overlaps Chromium init with server boot and eliminates polling delay.
- **Change:** Started `getPreferredPort` + `startNextServer` before `app.whenReady()`, replaced 350 ms HTTP polling with event-driven `nextServerReadyPromise` + 25 ms loopback check, and pre-created `BrowserWindow(null)` before `loadURL(currentUrl)`.
- **Before (Attempt 4) → After (10-run median / IQR):**
  - `electronServerReadyLogMs`: `970.1 ms (IQR 26.4)` → **`882.8 ms (IQR 41.0)`** (`-87.3 ms`)
  - `electronWindowReadyMs`: `1632.7 ms (IQR 36.0)` → **`1442.6 ms (IQR 61.2)`** (`-190.1 ms`; **`1.55x`** vs baseline `2236.0 ms`)
  - Memory (`electronMainPeakRssMb`): `170.8 MB` → **`158.2 MB`** (`-12.6 MB`)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `xvfb-run -a pnpm smoke:electron` all PASS.
- **Decision:** **KEPT** (`-190 ms` Electron cold launch and `-12.6 MB` main-process peak RSS).

### Attempt 6 — Pure-Node `PATH` resolution, mtime-cached ACP registry, and background default-agent pre-warm (`src/lib/acp/binaries.ts`, `src/lib/acp/registry.ts`, `src/app/api/acp/status/route.ts`)
- **Hypothesis:** `resolveOnPath()` forked 4 parallel `which` subprocesses per `/api/acp/status` call, `loadAcpRegistry()` re-read `acp.config.json` synchronously 18+ times, and the subsequent `/api/acp/models` handshake started serially only after status returned. Scanning `process.env.PATH` in-process, caching registry reads by file stat, and firing non-blocking `probeAcpSessionInfo()` for the primary installed stdio agent during initial `/api/acp/status` eliminates subprocess forks and overlaps ACP handshake with the client round-trip.
- **Change:** Replaced `which`/`where` subprocesses in `resolveOnPath()` with `fs.statSync` + `fs.accessSync`, added stat-keyed cache to `loadAcpRegistry()`, and triggered fire-and-forget `probeAcpSessionInfo()` in `GET /api/acp/status` (when `!refresh`).
- **Before (Attempt 4/5) → After (10-run median / IQR):**
  - `acpStatusMs`: `235.5 ms (IQR 11.7)` → **`212.9 ms (IQR 23.8)`** (`-22.6 ms`)
  - `acpProbeMs`: `98.8 ms (IQR 12.1)` → **`64.5 ms (IQR 14.2)`** (`-34.3 ms`, **`1.53x`**)
  - `serverToReadyToStreamMs`: `1329.9 ms (IQR 34.7)` → **`1242.0 ms (IQR 24.9)`** (`-87.9 ms`; **`1.62x`** vs baseline)
  - `firstTurnTtftMs`: `56.0 ms (p95 209.9)` → **`52.2 ms (p95 55.2)`** (`2.21x` vs baseline)
  - `serverToFirstDeltaMs`: `1392.6 ms (IQR 43.1)` → **`1293.9 ms (IQR 26.8)`** (`-98.7 ms`)
  - `webPageNavToAcpReadyMs`: `787.6 ms (IQR 29.9)` → **`743.2 ms (IQR 38.7)`** (`-44.4 ms`)
  - `webBootToAcpReadyMs`: `1993.6 ms (IQR 45.9)` → **`1911.0 ms (IQR 65.9)`** (`-82.6 ms`)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs` all PASS.
- **Decision:** **KEPT** (consistent median + p95 gains across ACP handshake, server ready-to-stream, and web ACP ready).

### Attempt 7 — Post-paint idle preloading of study-feed render chunks (`src/components/harness/workspace/WorkspaceFeed.tsx`)
- **Hypothesis:** Submitting the first prompt on an empty workspace triggered a 4-stage sequential chunk/CSS waterfall (`TurnList` → `MarkdownRenderer` + `rehype-highlight` → `MathMarkdownBlock` + `katex` → KaTeX CSS), causing `webPromptToFirstRenderMs` to stall at `965.8 ms` even though the ACP turn finished in `52 ms`. Preloading those three dynamic imports during `requestIdleCallback` after initial paint eliminates the waterfall without adding JS to the initial interactive path.
- **Change:** Added a one-time `requestIdleCallback` (250 ms timeout, 50 ms fallback) effect in `WorkspaceFeed.tsx` that prefetches `TurnList`, `MarkdownRenderer`, and `MathMarkdownBlock`.
- **Before (Attempt 6) → After (10-run median / IQR):**
  - `webPromptToFirstRenderMs`: `965.8 ms (p95 987.4, IQR 32.1)` → **`265.7 ms (p95 315.2, IQR 23.1)`** (**`-700.1 ms`, `3.64x`**; `3.66x` vs baseline `973.5 ms`)
  - `webBootToFirstAnswerMs`: `2896.3 ms (IQR 96.9)` → **`2285.6 ms (IQR 109.8)`** (**`-610.7 ms`**; **`1.62x`** vs baseline `3700.5 ms`)
  - `webPageNavToInteractiveMs`: `422.7 ms` → **`410.9 ms`** (no TTI regression)
  - Memory (`rendererHeapMb`): `17.1 MB` → `17.2 MB` (unchanged)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs` all PASS.
- **Decision:** **KEPT** (`3.64x` speedup on first-prompt render with zero initial TTI or memory regression).

### Attempt 8 — Non-blocking server-boot pre-warm of SQLite, ACP binary discovery, and default stdio ACP agent (`src/instrumentation.ts`)
- **Hypothesis:** Between Next.js `register()` completing and the browser finishing HTML/JS hydration (~400 ms), the Node server sat idle. Scheduling a non-blocking `setImmediate` warm-up (skipped during `phase-production-build`) to open SQLite, populate `binaryCache` via `detectInstalledAcpAgents()`, and run `probeAcpSessionInfo()` for the primary installed stdio ACP agent decouples renderer hydration from agent spawn/handshake and coalesces cleanly with `/api/acp/status`, `/api/acp/models`, and the first adopted track turn.
- **Change:** Added a guarded `setImmediate` boot pre-warm in `src/instrumentation.ts`.
- **Before (Attempt 6/7) → After (10-run median / IQR):**
  - `acpStatusMs`: `212.9 ms (IQR 23.8)` → **`165.3 ms (IQR 4.1)`** (`-47.6 ms`)
  - `acpProbeMs`: `64.5 ms (IQR 14.2)` → **`16.6 ms (IQR 0.6)`** (**`-47.9 ms`, `3.89x`**; **`5.17x`** vs baseline `85.8 ms`!)
  - `firstTurnTtftMs`: `52.2 ms (IQR 4.4)` → **`44.1 ms (IQR 1.7)`** (**`2.61x`** vs baseline `115.3 ms`!)
  - `serverToReadyToStreamMs`: `1242.0 ms` → **`1178.0 ms`** (`-64.0 ms`; **`1.71x`** vs baseline `2009.5 ms`)
  - `serverToFirstDeltaMs`: `1293.9 ms` → **`1222.0 ms`** (`-71.9 ms`; **`1.73x`** vs baseline `2119.7 ms`)
  - `modelsDoneMs` (web): `750.7 ms` → **`666.4 ms`** (`-84.3 ms`)
  - `webPageNavToAcpReadyMs`: `805.8 ms` → **`744.9 ms`** (`-60.9 ms`)
  - `webBootToFirstAnswerMs`: `2285.6 ms` → **`2235.6 ms`** (`-50.0 ms`; **`1.66x`** vs baseline `3700.5 ms`)
  - `electronWindowReadyMs`: `1504.5 ms` → **`1410.9 ms`** (`-93.6 ms`; **`1.58x`** vs baseline `2236.0 ms`)
  - Memory (bridge RSS / ACP children RSS): `116.5 MB / 25.6 MB (1 child)` (stable)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs` all PASS.
- **Decision:** **KEPT** (major ACP handshake and end-to-end latency gains across all 3 suites with tighter IQRs).

### Attempt 9 — Remove render-blocking `/api/fonts/css` on default fonts + piggyback `warmSessions` on `GET /api/acp/status` (`src/app/layout.tsx`, `src/lib/acp/acp-runtime.ts`, `src/lib/acp/manager.ts`, `src/app/api/acp/status/route.ts`, `useAgentStatus.ts`, `useAgentProbing.ts`, `useWorkspaceRuntime.ts`)
- **Hypothesis:** `<link rel="stylesheet" href="/api/fonts/css" />` in `<head>` blocked first paint on every cold load even when no custom font was active, and the browser still waited for a serial `/api/acp/models` HTTP round-trip even when server-boot pre-warm had already completed the ACP handshake. Making `/api/fonts/css` conditional on `mellon-reading-font === 'custom'` and returning already-warmed `warmSessions` on `GET /api/acp/status` removes both redundant cold-boot HTTP round-trips.
- **Change:** Moved `/api/fonts/css` link injection into `themeInitScript` for `rf === 'custom'` only; added synchronous `getWarmSessionInfo()` / `getWarmAcpSessionsForCwd()`; included optional `warmSessions` on `GET /api/acp/status`; hydrated `useAgentProbing` from `warmSessions` when `effectiveCwd` matches `serverCwd`.
- **Before (Attempt 8) → After (10-run median / IQR):**
  - `webPageNavToInteractiveMs`: `402.7 ms (IQR 17.8)` → **`361.4 ms (IQR 20.6)`** (`-41.3 ms`)
  - `statusDoneMs`: `587.1 ms (IQR 23.2)` → **`554.4 ms (IQR 26.5)`** (`-32.7 ms`)
  - `modelsDoneMs`: `666.4 ms` → **`0 ms` (eliminated)**
  - `webPageNavToAcpReadyMs`: `744.9 ms (IQR 23.8)` → **`610.4 ms (IQR 27.0)`** (`-134.5 ms`)
  - `webBootToAcpReadyMs`: `1950.4 ms (IQR 52.6)` → **`1827.6 ms (IQR 90.5)`** (`-122.8 ms`; **`1.49x`** vs baseline `2716.2 ms`)
  - `webBootToFirstAnswerMs`: `2235.6 ms` → **`2202.1 ms`** (`-33.5 ms`; **`1.68x`** vs baseline `3700.5 ms`)
- **Correctness:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `bench/verify-study-session.mjs`, `xvfb-run -a pnpm smoke:electron` all PASS.
- **Decision:** **KEPT** (`-41 ms` faster first interactive paint and `-135 ms` faster page-to-ACP-ready).

### Attempt 10 — Standalone lazy-load of `sql.js-fts5` in `src/lib/local-db.ts`
- **Hypothesis:** Dynamically importing `sql.js-fts5` inside `getSqlJsModule()` (without Attempt 3's lazy `ws-server`) would save ~11 MB RSS on Node 22+ where `node:sqlite` is used.
- **Change:** Converted top-level `import initSqlJs from "sql.js-fts5"` to type-only + dynamic `import("sql.js-fts5")` in `getSqlJsModule()`.
- **Before (Attempt 9) → After (10-run median / IQR):**
  - `serverReadyMs`: `997.1 ms (IQR 46.5)` → `1015.1 ms (IQR 24.7)` (`+18.0 ms`, within noise)
  - `bridgePeakRssMb`: `116.3 MB` → `116.4 MB` (unchanged — Next.js already avoided loading `sql.js-fts5` until fallback)
  - `webBootToFirstAnswerMs`: `2202.1 ms` → `2189.4 ms` (`-12.7 ms`, within noise)
  - `electronWindowReadyMs`: `1419.9 ms` → `1406.1 ms` (`-13.8 ms`, within noise)
- **Correctness:** All checks passed.
- **Decision:** **REVERTED** — all deltas were within measurement noise (`< 1 IQR`) and bridge RSS did not decrease.

---

## Final Results: Baseline vs. Final (10-Run Medians, Isolated Cold `MELLON_HOME`)

| Suite | Metric | Baseline Median (IQR) | Final Median (IQR) | Speedup / Delta |
|---|---|---:|---:|---:|
| Server | `serverReadyMs` (spawn → HTTP 200 `/`) | 1754.2 ms (36.3) | **997.1 ms** (46.5) | **1.76×** (-757.1 ms) |
| Server | `acpStatusMs` (cold boot APIs + `/api/acp/status`) | 171.3 ms (15.1) | **172.4 ms** (12.0) | ~1.00× (now also opens DB + loads route on demand) |
| Server | `acpProbeMs` (cold `/api/acp/models` handshake) | 85.8 ms (3.7) | **17.9 ms** (1.4) | **4.79×** (-67.9 ms) |
| Server | `serverToReadyToStreamMs` (spawn → ready-to-stream) | 2009.5 ms (40.7) | **1190.7 ms** (60.1) | **1.69×** (-818.8 ms) |
| Server | `firstTurnTtftMs` (cold `/api/acp/stream` → first `delta`) | 115.3 ms (15.5) | **45.9 ms** (3.1) | **2.51×** (-69.4 ms) |
| Server | `serverToFirstDeltaMs` (spawn → first streamed delta) | 2119.7 ms (48.1) | **1236.3 ms** (57.9) | **1.71×** (-883.4 ms) |
| Web | `webPageNavToInteractiveMs` (goto → PromptBar ready) | 394.7 ms (26.5) | **361.4 ms** (20.6) | **1.09×** (-33.3 ms) |
| Web | `webBootToInteractiveMs` (server spawn → interactive) | 2393.2 ms (85.7) | **1587.3 ms** (85.1) | **1.51×** (-805.9 ms) |
| Web | `modelsDoneMs` (serial `/api/acp/models` in browser) | 695.9 ms (54.8) | **Eliminated** (warm on status) | **∞** (0 extra round-trip) |
| Web | `webPageNavToAcpReadyMs` (goto → ACP model picker ready) | 709.5 ms (54.6) | **610.4 ms** (27.0) | **1.16×** (-99.1 ms) |
| Web | `webBootToAcpReadyMs` (server spawn → ACP ready) | 2716.2 ms (100.8) | **1827.6 ms** (90.5) | **1.49×** (-888.6 ms) |
| Web | `webPromptToFirstRenderMs` (Enter → `<h3>` rendered) | 973.5 ms (34.4) | **270.0 ms** (14.5) | **3.61×** (-703.5 ms) |
| Web | `webBootToFirstAnswerMs` (server spawn → first answer) | 3700.5 ms (124.7) | **2202.1 ms** (113.7) | **1.68×** (-1498.4 ms) |
| Electron | `electronServerReadyLogMs` (launch → Next `Ready in`) | 1133.5 ms (48.4) | **872.1 ms** (26.9) | **1.30×** (-261.4 ms) |
| Electron | `electronWindowReadyMs` (launch → `window-ready`) | 2236.0 ms (61.0) | **1419.9 ms** (48.8) | **1.57×** (-816.1 ms) |
| Memory | Bridge Peak RSS (`VmHWM`) / Heap Used | 189.4 MB / 92.3 MB | **116.3 MB / 50.2 MB** | **-38.6% RSS / -45.6% heap** |
| Memory | ACP Child Processes / Peak RSS | 2 procs / 51.0 MB | **1 proc / 25.6 MB** | **-50.0% processes & RSS** |
| Memory | Electron Main Peak RSS (`VmHWM`) | 170.5 MB | **158.1 MB** | **-12.4 MB (-7.3%)** |

---

## Stopping Evidence: Remaining Irreducible External Overhead

Final CPU profile (`bench/profile-startup.mjs`, total sampled CPU reduced from `2531.1 ms` → `1400.9 ms`, event-loop max stall reduced from `1029.2 ms` → `547.9 ms`) shows **zero Mellon business-logic hotspots** remaining in cold boot:

1. **Next.js 15 standalone server runtime (`~997 ms`)**:
   - `require("next")` + `require("next/dist/server/lib/start-server")`: **265 ms** measured directly.
   - V8 CJS module parse/compile (`wrapSafe`: **294.9 ms**, 21.1% of total CPU) + module stat/read (`internalModuleStat` 64 ms, `readFileUtf8` 34.6 ms, `readFileSync` 24 ms).
   - Next.js server page/component loader (`loadComponentsImpl` 275.6 ms, `requirePage` 257.4 ms, `app/page.js` 197.5 ms) + Edge Middleware VM (`edge-runtime/index.js` + `vm.createContext`, ~44 ms).
2. **Electron 45 / Chromium cold boot (`~1420 ms`)**:
   - Electron binary + Chromium multi-process init to `app.whenReady()` (~450–500 ms, now overlapped with Next.js boot).
   - Chromium renderer load + hydration of `354 kB` First Load JS (`webPageNavToInteractiveMs = 361 ms`).
3. **ACP v1 stdio turn execution (`45.9 ms` TTFT)**:
   - Actual ACP JSON-RPC round-trip (`session/prompt` → `thinking` → `tool` → 6 `delta`s → `usage` → `done`) is **10.8 ms**; the remaining ~35 ms is Next.js first-request route chunk load for `/api/acp/stream` + durable `TurnJournal.create()` `fsync` (~12 ms).

## Untested / Architectural Ideas to Reach 10×–20× (<225 ms Full Cold Boot)

1. **Persistent Node 22 V8 bytecode compile cache (`NODE_COMPILE_CACHE`)**: Spot-measured standalone boot at `1035 ms` (no cache) → **`786 ms` (-249 ms / -24%)** on warm compile cache. Left off by default in the benchmark to keep fresh-`MELLON_HOME` runs unbiased; wiring it to Electron `app.getPath("userData")` would give repeat desktop launches an immediate ~250 ms boost.
2. **Eliminate Next.js standalone server in Desktop mode (or run a static SPA + in-process `node:http`/`ws` bridge in Electron main)**: Removes the ~997 ms Next.js standalone child server and ~116 MB extra Node process (cutting backend boot to ~25–50 ms).
3. **Move loopback/token guard out of Next.js Edge Middleware VM into the Node HTTP server wrapper (`scripts/mellon-ws-bridge.cjs`)**: Eliminates `edge-runtime/index.js` + `node:vm` context creation on first request (~45–120 ms).
4. **Replace Electron with a native OS webview shell (e.g., Tauri/WKWebView/WebView2)**: Drops shell binary startup from ~450–500 ms down to ~80–120 ms.
5. **Trim client syntax highlighter (`rehype-highlight` / `highlight.js`)**: Replace all-language `rehype-highlight` (308 KB chunk) with a `lowlight` common-language subset + lazy grammar registration to further cut `webPromptToFirstRenderMs` (currently 270 ms) and initial chunk parse cost.











