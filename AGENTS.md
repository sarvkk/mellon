# AGENTS.md — Mellon Workspace Guide

This repository is an **Agentic Learning Harness** built with **Next.js 15 (App Router), React 19, TypeScript, and Tailwind CSS v4**. It connects to local coding & reasoning agents over the **Agent Client Protocol (ACP v1)** — `agy acp`, `claude-agent-acp`, `codex-acp`, `opencode acp`, and `copilot --acp` — and uses an AI-native UI design system modeled on **Beautiful UI** (`https://www.beautifului.dev/`).

## Learning Philosophy & Study Skills

Core thesis: **friction during learning is not what makes studying hard — it is what makes you understand something properly and apply it elsewhere.**

When the user is studying, exploring a concept, or using the harness's learning modes (`/explain`, `/plan`, `/feynman`, `/quiz`, `/code`, `/crucible`), load and follow the relevant skill in `.agents/skills/`:

- `.agents/skills/socratic-tutor/SKILL.md` — productive-friction Socratic tutoring with a 4-level hint ladder and transfer checks.
- `.agents/skills/feynman-teachback/SKILL.md` — plain-language teach-back auditing for jargon, causal gaps, and edge cases.
- `.agents/skills/active-recall-drill/SKILL.md` — 4-tier retrieval and near/far transfer drills with confidence calibration.
- `.agents/skills/first-principles-study/SKILL.md` — dependency-ordered study roadmaps with active gates at every milestone.
- `.agents/skills/crucible/SKILL.md` — day-zero adversarial reinvention (blind or zero-black-box) that breaks `v0 -> vK` designs with load-bearing kill traces before unmasking canonical terminology.

## UI Stack (`react-ui-stack` conventions)

This project follows the `react-ui-stack` skill, vendored at `.agents/skills/react-ui-stack/SKILL.md`. Read it before adding or changing UI components.

1. **One primitive layer: Base UI (`@base-ui/react`).**
   - shadcn/ui is configured with `"style": "base-nova"` and `"base": "base"` in `components.json`.
   - Use `render` (not Radix `asChild`) for composition: `<DialogTrigger render={<Button />}>`.
   - Do **not** add Radix packages, `vaul`, or mix primitive layers inside one component family.
2. **Agentic surfaces lead with Beautiful UI.** For AI-native surfaces (Loading State, Thinking Trace, Streaming Text, Approval Card, Tool Chips, Task Plan, Prompt Bar, Context Cards, Code Block / Diff, Agent Avatar, Sidebar Nav), start from `src/components/beautiful-ui/*` (Beautiful UI, MIT) and layer in shadcn AI Elements only for gaps. Keep these components modular and prop-driven.
3. **Use the installed library for each interaction:**
   - **Toasts** -> `sonner` (`toast()`, `toast.success()`, `toast.promise()`), one `<Toaster />` in `src/app/layout.tsx`.
   - **Inspector / bottom sheet** -> `src/components/ui/drawer.tsx` (shadcn's Base UI Drawer, `swipeDirection`, snap points, `render`; no Vaul).
   - **Command palette (`Cmd/Ctrl+K`)** -> `src/components/ui/command.tsx` (`CommandDialog` on Base UI Dialog + `cmdk`). Keep the keydown listener in the feature component and give every `CommandItem` a unique `value`.
   - **Dialogs, tooltips, inputs** -> `src/components/ui/*` (generated via `npx shadcn@latest add <name>`).
   - **Animated numbers / timers / percentages** -> `@number-flow/react` with `tabular-nums`.
   - **Restrained motion & accents** -> `motion/react` + Magic UI / Aceternity UI / RareUI / 21st.dev micro-effects in `src/components/effects/*`.
4. **Never hand-roll** a toast, modal, dropdown, select, tooltip, drawer, command menu, or chat scroll container.
5. **Design restraint:** crisp hairline borders, subtle shadows, high-contrast light/dark surfaces over heavy neon gradients. Enter with `ease-out`, keep transitions fast (`150ms-240ms`), and animate only where motion clarifies agent state (thinking, streaming, step progress, drawer drag, number changes).

## ACP Backend Architecture (`src/lib/acp/`)

- `src/lib/acp/protocol.ts`: Shared ACP v1 JSON-RPC 2.0 types, 6-runtime registry (`agy`, `claude`, `codex`, `opencode`, `copilot`, plus SDK-backed `grok`), model/effort defaults, and `UsageSnapshot` helpers.
- `src/lib/acp/binaries.ts`: Binary resolution and version probing across PATH, user installs, and T3 Code's managed tools (`~/.t3/tools/*`).
- `src/lib/acp/acp-runtime.ts`: Persistent `globalThis`-backed stdio ACP process pool multiplexed by `[agentId, lane, cwd]` (`MELLON_ACP_POOL_MAX`, default `6`) with per-track `sessionId` mappings across turns, `usage_update` and `config_option_update` parsing, and `session/cancel`.
- `src/lib/acp/study-lane.ts`: Isolates non-code tutoring turns into the `study` lane under `~/.mellon/study-cwd` (`MELLON_ACP_DISABLE_STUDY_LANE=1` to disable) and provisions Codex's isolated `~/.mellon/agent-homes/codex-study` home.
- `src/lib/acp/codex-app-server-runtime.ts`: Direct `codex app-server` JSON-RPC runtime with persisted `thread/resume` IDs, `speed` / `service_tier` support, and startup fallback to `codex-acp` (`codex-module.ts`).
- `src/lib/acp/usage-store.ts`: 60s TTL local usage/quota cache (90-day superset fetch, in-flight dedupe, `?refresh=1` bypass), `node:sqlite` read-only fast path with `sqlite3`/`python3` fallback, and async `mtime`/`size`-cached JSONL scans.
- `src/lib/acp/claude-module.ts`: Claude Code (`claude-agent-acp`) module with `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=1` and tool kind normalization.
- `src/lib/acp/codex-module.ts`: OpenAI Codex (`codex-acp`) module with shell/search tool normalization.
- `src/lib/acp/copilot-module.ts`: GitHub Copilot CLI (`copilot --acp`) module with `github.com/copilot` event capabilities `_meta`, `alwaysSetModel`, MCP/search tool normalization, and automatic restart + retry on Copilot's lost-session (`-32603`) error.
- `src/lib/acp/opencode-module.ts`: OpenCode (`opencode acp`) module with curated model ordering and tool kind normalization.
- `src/lib/acp/manager.ts`: Unified facade delegating to the runtime modules for `probeAcpSessionInfo`, `runLiveAcpPrompt`, `cancelLiveAcpPrompt`, and `resetLiveAcpTrack`.
- `src/app/api/acp/status/route.ts`: Detects installed `agy`, `claude`, `codex`, `opencode`, and `copilot` binaries on the host machine.
- `src/app/api/acp/models/route.ts`: Probes a runtime's live `configOptions` (models, modes, effort) before the first turn so the prompt bar picker populates immediately.
- `src/app/api/acp/abort/route.ts`: Cancels an in-flight turn via ACP `session/cancel`.
- `src/app/api/acp/stream/route.ts`: Live-only Server-Sent Events (SSE) endpoint driving persistent per-track agentic learning turns.

## Safe Refinement Workflow for Coding Agents

Never add an AI tool, coding agent, or automated assistant as a commit author or co-author. Keep commits and release commits attributable only to the repository owner or a human contributor.

1. Use **pnpm** only (`pnpm-lock.yaml`; no npm lockfile). Before handing off a code change, run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` (or `pnpm check` to run typecheck, lint, knip, and unit tests in parallel). Unit tests use the `esbuild`-backed loader in `scripts/run-tests.mjs` + `scripts/ts-test-loader.mjs`. In CI, `build` sets `CI_SKIP_NEXT_TYPECHECK=1` and uploads the Linux standalone bundle, which macOS reuses via `scripts/postbuild-standalone.mjs --refresh-native`.
2. Desktop app: `pnpm app:dev` (dev + Electron) or `pnpm app` (production build + Electron). Scripts already unset `ELECTRON_RUN_AS_NODE` for Electron launch on this machine.
3. **Mellon (light) is the default theme** (`data-theme="mellon"`); theme mode and presets live in **Settings → Appearance** (plus `Alt+T` quick toggle). Other presets include Slate (`data-theme="slate"`), True Dark (OLED `#000000` canvas, `data-theme="true-dark"`), T3 Chat, Grove, Ocean, Ember, and Iris. Always scope light preset overrides to `:root:not(.dark)[data-theme="..."]` so light variables never leak into dark mode. Use semantic tokens in `src/app/globals.css` (`canvas`, `panel`, `panel-2`, `line`, `ink`, `dim`, `brand`, `brand-soft`, `ok`, `danger`). Never use `text-muted` (collides with shadcn's `--muted`); use `text-dim`.
4. **Keep client/server boundaries clean:** `src/lib/llm/providers.ts` is imported by client code, so never import `node:fs`/`node:os`/`node:path` there. Inject server-only tools (`src/lib/llm/tools.ts`) from API routes (`src/app/api/acp/stream/route.ts`).
5. **Typing & persistence performance:** Keep keystroke state isolated inside `PromptBar` with debounced callbacks and store drafts separately (`mellon-drafts:v1`), never inside the `turnsByTrack` `localStorage` payload. Keep `rawWireEvents` live-only (omitted from persisted snapshots and cleared on hydrate), preserve metadata-only workspace saves when tracks/turns are unchanged, and route streaming FTS5 deferrals through the durable `ftsPendingTurns` outbox in `app_state`.
6. **Projects:** Directory browsing, creation, and instruction/skill scanning live under `/api/projects/{browse,mkdir,inspect,notes,tracks}` and `src/lib/projects-server.ts`. Every `cwd` / `projectPath` the client sends is validated against the server-side registry in `src/lib/project-registry.ts` (`~/.mellon/projects.json`; opening a project in `/api/projects/inspect` registers it). Pass the active project's path as `effectiveCwd` to ACP routes and HTTP tool executors.
7. **Local API security:** `src/middleware.ts` guards every `/api/*` route — loopback `Host` headers only, `Origin` (when present) must match the request host, and `Sec-Fetch-Site: cross-site` is rejected. New routes inherit this automatically. ACP tool permission requests flow through the pending-request store in `acp-runtime.ts` and `POST /api/acp/permission`, which renders an `ApprovalCard` in the feed.
8. **ACP sessions:** `session/new` returns `configOptions` (model/mode/effort) and sometimes `modes`. Apply mode with `session/set_mode` (fallback `session/set_config_option` with `configId: "mode"`), and switch model with `session/set_config_option` (`configId: "model"`), fallback `session/set_model`. Emit the `session` SSE event so the prompt bar can populate its model picker.
9. **Add shadcn components** with `pnpm dlx shadcn@latest add <name>` while `components.json` stays on `style: "base-nova"`. Never install Radix or Vaul alongside Base UI.
10. **Keep `src/components/beautiful-ui/` modular and prop-driven.**
11. **Never hardcode API keys or secrets;** pass auth through each CLI's native ACP auth flow (`agy acp --login`, `opencode`, `copilot`) or `.env.local` / Settings → Models & Agents. Environment API keys (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) attach only to their official provider hosts and local provider base URLs must be loopback.
