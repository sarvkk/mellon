# Changelog

All notable changes to Mellon are documented here. Entries are generated from
commit messages on `main` by semantic-release; see [docs/releases.md](docs/releases.md)
for the commit convention and pipeline.

## Unreleased

### Features

- Responsive workspace with a mobile navigation drawer, keyboard sidebar resizing, and a centered new-track composer
- SQLite workspace migration preserves browser-only tracks and drafts alongside project history and keeps deleted tracks from returning after restart
- Cross-platform packaging: macOS DMG/zip (Hardened Runtime entitlements), Windows NSIS installer, signed-secret hooks, and a Linux/macOS/Windows release matrix with prebuilt installer handoff
- In-place desktop auto-updates via `electron-updater` with progress and **Restart to update**, plus native Electron desktop notifications
- Local SQLite FTS5 search (`sql.js-fts5` fallback on Node 20) covering tracks, turns, study notes, and knowledge-graph concepts surfaced through `Cmd/Ctrl+K` and `/api/search`
- MCP passthrough gateway at `/api/mcp` (JSON-RPC 2.0 `initialize`, `ping`, `tools/list`, `tools/call`) wrapping Mellon's built-in tools with plan-mode default
- Custom ACP agent registry overrides in `~/.mellon/acp.config.json` with Settings editor, ACP v2 subagent/background-shell event chips, live ACP resource monitor, and Windows WSL agent targeting
- React Compiler enabled for the Next.js build

### Security & Hardening

- Per-launch `MELLON_SESSION_TOKEN` enforcement with Electron httpOnly cookie priming, `/?token=` remote pairing bootstrap, and Bearer/header/cookie extraction
- Provider API keys moved server-side to the OS keychain or AES-256-GCM encrypted file; legacy localStorage keys migrated and stripped
- Rolling logs (`~/.mellon/logs/mellon.log`) and `/api/diagnostics` + **Copy diagnostics** in Settings
- Playwright E2E suite, Electron smoke test, performance profiler (`pnpm perf`), and expanded unit tests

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
