# Changelog

## [0.9.1](https://github.com/sarvkk/mellon/compare/v0.9.0...v0.9.1) (2027-01-01)

### Features

- **First-Run Walkthrough & Tour:** Opened fresh workspaces with **Welcome to Mellon** (sample tutoring exchange, optional agent/theme setup, and offline practice without an account or API key), expanded the interactive workspace tour to 5 viewport-aware steps with editable example prompts, and added replay via **Settings → Learning → Replay tour** or `⌘K` / `Ctrl+K` (`Replay Mellon walkthrough`) ([#66](https://github.com/sarvkk/mellon/pull/66)).
- **Dark Themes & Resume Prompt:** Lightened the Mellon dark sidebar for clearer navigation contrast, refined **True Dark** with neutral grays over a pure black canvas and a softer blue control accent, and replaced the full-width resume banner with a compact, dismissible pill above the composer ([#67](https://github.com/sarvkk/mellon/pull/67)).

### Bug Fixes

- **Model Picker & Settings Navigation:** Routed **Configure runtimes** in `ModelPickerDialog` directly to **Settings → Agents** or **Settings → Providers** based on the selected runtime, and preserved onboarding progress across visits to connection settings ([#66](https://github.com/sarvkk/mellon/pull/66)).
- **Feed Scroll & Continuation State:** Softened the composer seam while keeping the feed clear of the prompt dock, and kept dismissed continuation prompts hidden across reloads while track turns hydrate ([#67](https://github.com/sarvkk/mellon/pull/67)).

## [0.9.0](https://github.com/sarvkk/mellon/compare/v0.8.1...v0.9.0) (2026-12-31)

### Features

- **Experimental Labs (`Settings → Labs`):** Added opt-in **Economy mode** (low reasoning effort, standard speed tier, concise tool-frugal prompt hint, and a **Full effort once** banner override), **Blind recall** in Micro-Drill, and **Closed-book Reader** section concealment during checkpoints.
- **UI, Themes, & Reader:** Added a resizable split-pane Mnemonic Reader, inline turn details, math code blocks, custom theme editing with contrast checks, and an editable **Agent handoff** dialog (toggle recent context, mastered concepts, and failed prompts).
- **Performance & Quota Guard:** Added lazy per-track turn hydration (`GET /api/workspace/tracks/[trackId]`) and a live Codex quota status bar (`GET /api/acp/codex-quota`) with rate-limit/quota detection.
- **Track & Desktop Workflows:** Added a draft-safe **Track destination** picker with live provider/project badges, non-truncating Fork badges, and native Electron file-save IPC for Scar-Tissue exports.

### Bug Fixes

- **Reader & PDF:** Extracted arXiv title/author metadata, protected TeX math from tag stripping, rendered trusted arXiv raster figures inline (with source links for object/SVG figures), hashed section IDs by content, preserved pending checkpoints across source switches, and bundled Node-20-compatible `unpdf@1.4.0`.
- **Workspace & Search:** Kept `cmdk` remote search groups mounted with stable item values, stopped preference-only patches from advancing workspace revisions, and checked metadata signatures on conflict recovery.
- **Notes & Links:** Scoped `save_note` to the active project, collision-safely adopted stray study-lane notes, and opened clickable note links directly in the Notes drawer.
- **Tutoring, Crucible, & Audit:** Required learner-vs-tutor evidence attribution for progress checks, rejected rubber-stamped Crucible `v0` passes, preserved Quick Capture metadata with a **Studied** tab, and ranked multi-word phrases in History Audit.

## [0.8.1](https://github.com/sarvkk/mellon/compare/v0.8.0...v0.8.1) (2026-12-29)

### Features

* **graph:** upgrade 2D/3D knowledge graph, persist session token, and UI polish ([#46](https://github.com/sarvkk/mellon/issues/46)) ([02d8983](https://github.com/sarvkk/mellon/commit/02d89834749b1a1f2b7c5831315577457eafaf1b))
* **sidebar:** stack provider icons on tracks and refresh README screenshots ([91b408c](https://github.com/sarvkk/mellon/commit/91b408c9a0912d11651d429c41ca8c9ff7c35cca))

## [0.8.0](https://github.com/sarvkk/mellon/compare/v0.7.0...v0.8.0) (2026-12-29)

### Features

* **drill:** add code/prose editor mode and hint toggle to micro-drills ([c32c843](https://github.com/sarvkk/mellon/commit/c32c843935182a2758622a2a210ce96606ef050c))
* **tutor:** add editable roadmaps, evidence-based assessment recovery, and tutor evals ([4c0e95b](https://github.com/sarvkk/mellon/commit/4c0e95b2e8ea2b5cb24dc872954e74091dfb499c))
* **ui:** add roadmap editor, workspace tour, onboarding polish, and e2e updates ([070e5ce](https://github.com/sarvkk/mellon/commit/070e5ce4473505d4acddbb9c38ddb131440a2b04))

### Bug Fixes

* **persistence:** harden SQLite journaling, ws shutdown, and CI checks ([9ade6a9](https://github.com/sarvkk/mellon/commit/9ade6a99552ac9dc547b0dc5df090e0c9da58027))

### Performance Improvements

* **acp:** add study/code lanes, direct Codex app-server, multiplexed pool, and speed picker ([58b3721](https://github.com/sarvkk/mellon/commit/58b3721ee96ccb9b9f9b7583da999bf15df07f53))
* **acp:** cache Codex and Grok runtime probes ([#23](https://github.com/sarvkk/mellon/issues/23)) ([17db780](https://github.com/sarvkk/mellon/commit/17db780e0a438177dde50499dfba76703b3299bb))
* **acp:** pause hidden inspector polling and read RSS asynchronously ([#22](https://github.com/sarvkk/mellon/issues/22)) ([355bf46](https://github.com/sarvkk/mellon/commit/355bf46dec3ff10a30d567e5a5a98713b30c6118))
* **acp:** recover turn journals from head and tail ([#20](https://github.com/sarvkk/mellon/issues/20)) ([7e90692](https://github.com/sarvkk/mellon/commit/7e906927c2e0a9a437492fb29f893bae36c65bf0))
* **acp:** resolve probe waits early and skip redundant Copilot model RPCs ([#25](https://github.com/sarvkk/mellon/issues/25)) ([f55e5a7](https://github.com/sarvkk/mellon/commit/f55e5a72f9beaaff8be08f256b7cdb8c43fabf0d))
* **checkpoints:** fetch checkpoint metadata in a single git for-each-ref call ([#34](https://github.com/sarvkk/mellon/issues/34)) ([0470a5c](https://github.com/sarvkk/mellon/commit/0470a5c06996914886a328ef1d6cbabea05d41e7))
* **db:** remove redundant db.persist calls after auto-transacting writes ([#30](https://github.com/sarvkk/mellon/issues/30)) ([0332998](https://github.com/sarvkk/mellon/commit/0332998163290f9760c9d417ed99e6d574e53aed))
* **db:** skip no-op sql.js persist on read-only transactions ([#37](https://github.com/sarvkk/mellon/issues/37)) ([6304cd1](https://github.com/sarvkk/mellon/commit/6304cd1f4892865cfd608ab26460cd0ca61d278a))
* **graph:** batch study turn reads ([#21](https://github.com/sarvkk/mellon/issues/21)) ([dc0d27d](https://github.com/sarvkk/mellon/commit/dc0d27d601c95629768be17061dcb599e1cab348))
* **graph:** cache knowledge graph reads and throttle focus refreshes ([#29](https://github.com/sarvkk/mellon/issues/29)) ([ca3e6b6](https://github.com/sarvkk/mellon/commit/ca3e6b6025015eedcb99416dc7421e07ee55cfb6))
* **graph:** collapse gradeConceptInStore into a single transaction ([#39](https://github.com/sarvkk/mellon/issues/39)) ([35ff681](https://github.com/sarvkk/mellon/commit/35ff68115c432700dd23a936f3c549d29949a91f))
* **graph:** diff SQLite graph writes and combine flight seed-and-grade ([#32](https://github.com/sarvkk/mellon/issues/32)) ([2b1ee9a](https://github.com/sarvkk/mellon/commit/2b1ee9a9384ebc371d36214eb6fadac5feb9875f))
* **graph:** filter loadStudyGraph turn reads in SQL to tracks with outcomes ([#33](https://github.com/sarvkk/mellon/issues/33)) ([a5f6da0](https://github.com/sarvkk/mellon/commit/a5f6da0939354af5737af9c42b17c4b246460d4a))
* **graph:** reuse study recovery checks after unrelated grades ([#44](https://github.com/sarvkk/mellon/issues/44)) ([3f3fdfc](https://github.com/sarvkk/mellon/commit/3f3fdfc4a0218cea5d63f1dc3a2ddfeb7e368926))
* **graph:** scope studyGraphCache invalidation to turns writes ([#43](https://github.com/sarvkk/mellon/issues/43)) ([fb71f6b](https://github.com/sarvkk/mellon/commit/fb71f6bf1ffeec9bc2cd23193b0821a4c1fd0d0c))
* **graph:** skip redundant loadStudyGraph turn scans when DB is unchanged ([#38](https://github.com/sarvkk/mellon/issues/38)) ([17e7bb1](https://github.com/sarvkk/mellon/commit/17e7bb1db59063d2d9c00d60cfdcb4714b1eef96))
* **llm:** enable Anthropic prompt caching and cache project context ([#26](https://github.com/sarvkk/mellon/issues/26)) ([9e0caaa](https://github.com/sarvkk/mellon/commit/9e0caaae0287dc3554b0e36174d18cb6e9c8ce55))
* **runtime:** stop draft edits and unchanged switches from triggering full workspace saves ([#35](https://github.com/sarvkk/mellon/issues/35)) ([baa604f](https://github.com/sarvkk/mellon/commit/baa604fde60a781c8a3b64f6c7b5cbf727816daf))
* **search:** skip FTS5 re-indexing during active turn streaming ([#42](https://github.com/sarvkk/mellon/issues/42)) ([88d5a93](https://github.com/sarvkk/mellon/commit/88d5a933ce83ac6bb9291f3416b0b6893f2a8ae8))
* **search:** skip FTS5 re-indexing in writeWorkspace when indexed text is unchanged ([#41](https://github.com/sarvkk/mellon/issues/41)) ([6f2d10b](https://github.com/sarvkk/mellon/commit/6f2d10b2ab5eb86b39900c17e223d9af1b77af6c))
* **search:** speed up FTS backfills and document sync ([#18](https://github.com/sarvkk/mellon/issues/18)) ([d77e7b6](https://github.com/sarvkk/mellon/commit/d77e7b65f1be4d44663a09d15305eefe2c4c6b65))
* **ui:** remove motion and zod from home first-load bundle ([#24](https://github.com/sarvkk/mellon/issues/24)) ([e267c8c](https://github.com/sarvkk/mellon/commit/e267c8c1c08066e72072b5a1b7bfbc2599992414))
* **usage:** cache local usage queries, add native sqlite fast path, and async-cache JSONL scans ([#28](https://github.com/sarvkk/mellon/issues/28)) ([38b790a](https://github.com/sarvkk/mellon/commit/38b790a0d6f6a94ada138257fc60eb9c46c30459))
* **workspace:** reduce SQLite trips for turn receipts and deletes ([#19](https://github.com/sarvkk/mellon/issues/19)) ([c8b2b2d](https://github.com/sarvkk/mellon/commit/c8b2b2dbb45d2f489f46bded1fc3c4635bbf0b96))
* **workspace:** send metadata-only saves when tracks and turns are unchanged ([#36](https://github.com/sarvkk/mellon/issues/36)) ([fcb17a0](https://github.com/sarvkk/mellon/commit/fcb17a063dd45b12b9c39e5142f3c5646c65d417))
* **workspace:** skip redundant turn receipt write transactions ([#31](https://github.com/sarvkk/mellon/issues/31)) ([e961fe1](https://github.com/sarvkk/mellon/commit/e961fe191e71fa1c6a7f131e67ca5487ce2775a8))
* **workspace:** stop persisting rawWireEvents in turn snapshots ([#27](https://github.com/sarvkk/mellon/issues/27)) ([7b7600e](https://github.com/sarvkk/mellon/commit/7b7600edd9b23dbbd570df8681b31b33454ef4ed))

## [0.7.0](https://github.com/sarvkk/mellon/compare/v0.6.0...v0.7.0) (2026-12-28)

### Features

- First launch opens a skippable offline hash-table prediction before provider setup, with onboarding progress and no credentials required for the exercise.
- Added local review reminders in **Settings → Tools & Info**: at the chosen local time, the running app checks the active project's review queue and offers a Micro-Drill once per local day when concepts are due.
- Connected **Review** to Settings and the returning-user analytics notice, and added next-review feedback at the end of a response plus animated mastery progress.
- Added safe Scar-Tissue lab sharing with a preview of failed attempts, passing checks, and a Mellon link; native share can include a PNG, while code, lab names, and test output stay private.

### Learning Experience

- Multiple-choice quizzes support number-key option focus and Enter to confirm; after revealing a recall answer, press 1–4 to focus a rating and Enter to save it.
- **Agent activity** now consolidates reasoning, tools, and plans in order of first appearance, using the existing activity timeline disclosure.
- Deduplicated learning evidence, fixed mastery promotions and quiz replay counts, and kept activity chronological.

### Privacy

- App analytics are off by default for new and existing users. Opting in via first launch or **Settings → Tools & Info** allows a random installation UUID, app starts, and completed-turn metadata (agent category, study mode, outcome, duration bucket) to be sent via `ingest.mellonlab.space` to PostHog.
- Added server-side event allowlist validation, consent-file gating, and a Cloudflare Worker with rate limits. No prompts, answers, code, project identifiers, credentials, local learning counts, or performance traces are sent. Disable at any time, or set `DO_NOT_TRACK=1` or `MELLON_TELEMETRY_ENABLED=false`.
- Added `scripts/verify-analytics.mjs` for isolated startup consent checks with intercepted fetch.

### Reliability & Release

- Fixed reminder lock queuing, Electron capture shortcuts, mode transitions, and cleared workspaces restoring completed turns.
- Added end-to-end coverage for the collapsed and expanded activity timeline, onboarding, settings disclosure, and analytics notice.
- The release workflow now offers a Windows-only target and verifies the x64 NSIS installer is non-empty and Authenticode-valid before upload.

## [0.6.0](https://github.com/sarvkk/mellon/compare/v0.5.0...v0.6.0) (2026-12-27)

### Features

- Opened directly in the composer with an optional replayable tour (**Take a tour**), an offline hash-table first lesson (**Try an offline exercise**), live-probe model recommendations, and topic recovery after sign-in or model failures.
- Separated **Study packs** from authoring (**Manage packs**) and added two beginner starter packs (**Will everyone fit?** and **Check a grocery receipt**).
- Upgraded the Mnemonic Reader with **Choose local PDF** upload (multipart, 25 MB), server-side file search (`query`, `pdfOnly`, up to 10,000 scanned entries), **Show more** pagination, and saved visible reading position.
- Added last-two-run comparison and progressive hint updates to Live Labs, plus grounded checkpoint verification in the Reader.

### Learning Experience

- Added a continuation card derived from saved turns, drafts, Reader sections, and live labs, plus sidebar **All / Unfinished / Recent** filters and automatic hiding of repeated runtime labels when all tracks use one agent.
- Unified the project-scoped review queue (`GET /api/review/triage`, `POST /api/review/grade`), resumable 60s Micro-Drill batches, and evidence-led concept details separating self-ratings from demonstrated recall and transfer.
- Added an optional **Weekly review** in **Study tools** tracking verified applications, delayed transfer (`>= 7` days), recurring gaps, open questions, and fresh application prompts.
- Verified focus restoration and visible focus rings across all 8 light/dark themes.

### Reliability & Performance

- Added a save-failure banner with **Copy unsaved work**, **Download unsaved work**, and **Retry save** (including preference sync), plus load-error recovery and profile save retry.
- Added local perceived-performance metrics (`window.__mellonPerf` and browser Performance API marks) for cold start to composer, model readiness, first answer, and large-track reopen.

### Privacy

- Kept search queries (`POST /api/search`), Electron clipboard captures (`mellon:take-clip` IPC), and prompt handoffs out of URLs.
- Restricted URL navigation state to allowlisted static enums (`panel`, `packDifficulty`, `graphView`, `graphMastery`, `graphScope`) with no paths or text.
- Stored optional weekly learning counters (`mellon-learning-counts:v1`) strictly on-device as UTC dates and aggregate totals, resettable from **Weekly review**.

## [0.5.0](https://github.com/sarvkk/mellon/compare/v0.4.0...v0.5.0) (2026-12-26)

### Features

- Upgraded the Live Lab editor with scroll-synced line numbers, syntax highlighting, `Tab`/`Shift+Tab` indentation, `Cmd/Ctrl+Enter` execution, and SQLite-backed `v0..vK` draft/attempt persistence.
- Added per-project Python virtualenv discovery and selection (`GET /api/labs/venvs`, `POST /api/labs/run`) alongside two new flagship Python live labs (**LSM-Tree** and **Congestion Control**).
- Added an in-app Study Pack authoring & editing form inside **Study & Crucible Packs** so custom packs no longer require hand-writing `.mellon-pack.json`.
- Added local PDF support in the Mnemonic Reader (`pdftotext` / Python fallback, up to 25 MB) with page-sectioned checkpoints and SQLite-backed verified sections.

### Performance & Reliability

- Added idle TTL and LRU cap eviction to the persistent ACP runtime pool, Electron `NODE_COMPILE_CACHE` for faster repeat launches, lazy `rehype-highlight` code block loading, and incremental `PATCH /api/workspace` mutations with unified SQLite `app_state` preferences.
- Added `SHA256SUMS.txt` checksums and GitHub build provenance attestations (`actions/attest@v4`) to releases, PR Conventional Commits validation, `mellon-site` release dispatch, and `TRADEMARK.md` / `mellonlab.space` branding links.

## [0.4.0](https://github.com/sarvkk/mellon/compare/v0.3.1...v0.4.0) (2026-12-25)

### Features

- Run Python 3 `mellon-lab` challenges locally via `POST /api/labs/run` (`MELLON_PYTHON_BIN`), including the Tiled SRAM Attention live lab.
- Added progressive lab hint gating (`hints`, `noHints`, `hintsUnlockAfter`), `DELETE /api/projects/notes` with FTS5 cleanup, and in-app `Cmd/Ctrl+Shift+M` for 60s Micro-Drills.
- Updated Mellon light as the default theme across 8 presets, refined Study Packs, Scar-Tissue cards, and Knowledge Graph views, and added the project website link in **Settings → Tools & Info**.

### Security & Stability

- Isolated Python referee results off the learner-writable cwd (`fd 3` pipe on Unix, separate directory on Windows), added `RLIMIT_AS`/`RLIMIT_NPROC` limits, and killed full process groups on timeout/exit.
- Hardened SSRF checks with full IPv6 parsing and DNS fail-closed handling, worktree symlink ancestor checks, `bash` tool `cwd` enforcement, non-destructive `master.key` validation, and macOS Keychain stdin writes.
- Fixed ACP priming-after-success, callback cleanup, expired turn eviction, corrupt journal isolation, honest transport errors, Crucible lab reset preservation, flight abort, undo/redo, and checkpoint revert guards.
- Removed 1,600+ lines of unused UI code and duplicated helpers across workspace, API, runtime, Electron, and tests.

### Docs & CI

- Refreshed light/dark screenshots for the workspace, knowledge graph, Study Packs, and Python live lab, and synced README, docs, and `AGENTS.md`.
- Parallelized `pnpm check` and split Linux CI with cached Next.js builds, tarred standalone artifacts, sharded E2E smoke tests, and deduplicated release verification.

## [0.3.1](https://github.com/sarvkk/mellon/compare/v0.3.0...v0.3.1)

### Startup and first answers

- The desktop app starts its local server while the window opens. If the startup message is missing, Mellon checks the server directly.
- The first prompt can reuse the agent session that loaded your model choices. The workspace also loads the answer renderer during idle time.

### Agents and projects

- Opening a saved project uses its own model choices. Mellon waits for the selected agent and project before starting a session.
- The model picker waits for delayed Copilot options. The ACP Inspector shows setup requests and replies in order, even when you send a prompt during setup.
- Windows finds agent commands with explicit .exe or .cmd extensions and handles quoted folders on PATH.

### Workspace

- Switch to a previously uploaded reading font without reloading the workspace.
- The 2D knowledge graph has a revised layout. Workspace icons are refreshed, and Linux packages include desktop icons in multiple sizes.

## [0.3.0](https://github.com/sarvkk/mellon/compare/v0.2.0...v0.3.0) (2026-12-24)

### Features

* add FSRS/FIRe triage, study packs, micro-drill tray, mnemonic reader, and sandboxed labs ([8120112](https://github.com/sarvkk/mellon/commit/8120112ca2f6bb7c088ccf14d176271549b4e0f5))
* add Raycast-style keyboard Micro-Drill HUD and macOS packaging support ([0e89363](https://github.com/sarvkk/mellon/commit/0e89363f765fd265020809121080d0f263fb0d98))
* add Real-Repo Flight Simulator, closed-loop KG-RAG memory, and epistemic calibration ([0429ba1](https://github.com/sarvkk/mellon/commit/0429ba116bfdaab25cd8e8fe5247b25d4ff5af9c))
* apply Mellon brand kit and polish macOS/iOS fullscreen titlebar ([986d9cc](https://github.com/sarvkk/mellon/commit/986d9ccc74782a8a12c4542171e5e85de36ad73c))
* polish micro-drill centering and UX, harden cross-window sync, and add Grok runtime support ([2235927](https://github.com/sarvkk/mellon/commit/22359275c44b46452b9221a3b7ae22833d23dce6))

### Bug Fixes

* derive drill confidence button names from visible shortcuts and labels ([604f9de](https://github.com/sarvkk/mellon/commit/604f9de819c27949ddfad0053b6cdba6e9fab5ad))
* keep ad-hoc macOS signing enabled on pull request builds ([6a5f299](https://github.com/sarvkk/mellon/commit/6a5f2991abc5ffa7263cae6ad63121b4a1ec3d7e))
* ship Cursor SDK dependencies and preserve macOS bundle signatures ([5d83739](https://github.com/sarvkk/mellon/commit/5d83739f7462592ea4da1282569d4d5b9e0bd82b))

See [the release guide](docs/releases.md) for versioning and packaging.

## [0.2.0](https://github.com/sarvkk/mellon/compare/v0.1.0...v0.2.0)

### Upgrading from 0.1.0

- Install 0.2.0 manually. The desktop updater ships with this release and can handle future updates on supported installations.
- Back up your workspace before upgrading. Mellon imports tracks and drafts from browser storage and project history into a local SQLite database. It remembers deletions so old tracks stay deleted after restart.

### Study workspace

- Reconnect to a running turn after a refresh. If the server stopped, reopen the saved output and continue with a new prompt.
- Transfer a workspace to another machine, restore a database backup, or revert project changes using checkpoints.
- Review concepts when they're due. Mellon adjusts the interval after each review and looks for evidence that you can apply a concept to a new example before marking it mastered.
- Added `/crucible` learning mode and skill for day-zero adversarial reinvention (`v0 -> vK` kill traces before canonical terminology).
- Render workspace and agent-generated local images inline via `/api/media`, and mark them up in the built-in Image Annotator to send back to the composer.
- Stash and pop draft messages in the composer with `Cmd/Ctrl+S`.
- Search track titles, prompts, answers, notes, and concepts with `Cmd/Ctrl+K`. SQLite FTS5 indexes changes as you save.
- Filter tracks with `Cmd/Ctrl+Shift+F`, navigate results with the keyboard, and pin tracks to keep them at the top.
- Resize the sidebar with the keyboard, use the navigation drawer on small screens, and start a track from a centered composer.
- Set **Ocean** (light) as the default appearance preset, preview all seven presets, follow the system light or dark setting, and pick installed system fonts or upload custom `.woff2`/`.woff`/`.ttf`/`.otf` reading fonts.

### Agents and tools

- Hand work off between agents, override agent commands in Settings, and run Linux agents through WSL on Windows.
- Inspect ACP v2 subagent and background shell events and check memory use by runtime.
- Connect MCP clients to `/api/mcp`. The gateway defaults to read-only plan mode.

### Desktop and maintenance

- Added Linux, macOS, and Windows packaging to the release workflow (with bundled `electron-updater` and prepared release notes support), native desktop notifications, update download progress, and **Restart to update**.
- Desktop sessions use a per-launch token. Remote clients can pair through a one-time visit to the token URL.
- Mellon moves saved provider keys out of browser storage into the OS keychain or an AES-256-GCM encrypted file.
- Copy diagnostics from Settings and inspect rolling logs when troubleshooting.
- Enabled React Compiler and added Playwright tests, an Electron smoke test, and performance measurements.

## [0.1.0](https://github.com/sarvkk/mellon/compare/v0.0.0...v0.1.0) (2026-12-22)

### Features

- Added learning profile and knowledge graph ([1c6cb32](https://github.com/sarvkk/mellon/commit/1c6cb32b558cf310e283707d53f93d7f411ea996))
- Agentic learning workbench with Socratic (`/explain`), roadmap (`/plan`), Feynman teach-back (`/feynman`), active recall (`/quiz`), and runnable code (`/code`) modes
- ACP v1 runtime support for Antigravity, Claude Code, Codex, OpenCode, and GitHub Copilot, plus local (Ollama, llama.cpp, LM Studio) and hosted HTTP providers (OpenRouter, OpenAI, Anthropic)
- Guided 4-step first-run onboarding walkthrough with editable Learner Profile and personalized tutoring system prompt (injected into HTTP and ACP sessions)
- Learning-first new-track composer that keeps runtime, model, effort, and session-mode controls tucked inside active conversations
- Interactive 2D/3D Study & Knowledge Graph (per-track and overall) powered by `react-force-graph-2d` and `react-force-graph-3d`, with mastery tracking (`introduced`, `practiced`, `mastered`, `gap`), hidden `<mellon-concepts>` extraction, jump-to-turn links, and one-click quiz/teach-back actions
- Two-pane Runtime & Model Picker dialog (`Cmd/Ctrl+M`) with live/preset/auth status badges, context window hints, provider tags, copyable install/login commands, and inline reasoning effort pills; themed Base UI `Select` popups throughout Settings → Models & Agents
- T3 Code-inspired low-glare **Slate (T3)** default palette alongside True Dark, Grove, Ocean, Ember, and Iris; simplified 5-tab Settings hierarchy
- In-app Study Notes drawer, Markdown track export, full-text turn search in `Cmd/Ctrl+K`, turn Retry & Fork, spaced-repetition snooze rescheduling (`+1d` / `+3d` / `+7d`), undo toasts for destructive deletes, and portal-based track action menus
- Interactive ACP permission approval card (`session/request_permission`), stick-to-bottom auto-scroll with Jump to latest, auto-growing composer with IME guard and slash-menu keyboard nav, and draggable sidebar resize (`200px`–`480px`)
- Electron desktop shell with bundled Next.js standalone server, deterministic loopback port (`3933`) for persistent state, saved window bounds, and persistent `Ctrl/Cmd + + / - / 0` zoom (`70%`–`160%`)
- In-app changelog and optional GitHub Releases update check under **Settings → System & About**

### Security & Stability

- Loopback `Host` and same-origin `Origin` / `Sec-Fetch-Site` middleware guard on all `/api/*` routes
- Server-side project allowlist (`~/.mellon/projects.json`) enforced across ACP and project endpoints
- Host environment API keys bound strictly to official provider hosts; loopback restriction on local providers
- Symlink-safe project path containment, `$`-safe `edit` replacements, and DNS/private-IP/manual-redirect/size-cap hardening on `web_fetch`
- Electron `will-navigate` origin guard, default-deny Chromium permission handlers, and `SIGTERM` → `SIGKILL` shutdown escalation
- Fixed ACP cold-start spawn race, per-track concurrent turn guards, streaming `localStorage` throttling, Markdown memoization, and SSE error surfacing
- Added unit test suite (`pnpm test`) and release pipeline verification (`pnpm typecheck`, `pnpm lint`, `pnpm test`)
