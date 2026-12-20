# Features

## Projects & Saved Tracks

Add any local folder from the **Projects** section in the sidebar using the interactive directory browser (`/api/projects/browse`). You can create new folders inline (`/api/projects/mkdir`).

When you add or open a project, Mellon scans for instruction and skill files (`/api/projects/inspect`):

- `AGENTS.md`, `CLAUDE.md`, `SKILLS.md` / `skills.md`, `GEMINI.md`, `README.md`
- `SKILL.md` files under `.agents/skills`, `.claude/skills`, `.codex/skills`, and `skills`

Selecting a project:

- Sets `cwd` for ACP runtimes and appends discovered instructions and skills to HTTP provider system prompts.
- Filters the **Tracks** list to that project (with a **Show all** toggle).
- Loads and saves tracks in `<project>/.mellon/tracks.json` (`/api/projects/tracks`). You can move existing tracks into or out of a project from each track's `...` menu.

## Tracks & Drafts

Tracks are created only after you send a prompt. Clicking `+` or **Mellon** while typing saves your text as an **Unsaved draft** pinned at the top of the sidebar. Per-thread drafts persist separately in `mellon-drafts:v1`, decoupled from conversation history so typing stays responsive.

## Rich Answer Rendering

`StreamingAnswer` renders:

- GitHub-Flavored Markdown tables, lists, blockquotes, horizontal rules, and external links.
- Fenced code blocks with syntax highlighting (`rehype-highlight`), language headers, per-block copy buttons, and wrap/font-size controls. Open fences auto-close while streaming.
- Inline and display LaTeX math (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) via KaTeX.

## Readable Tool Calls & Minimap

- **ToolChips** parses JSON tool payloads, replaces opaque call IDs (`call_...`, `custom_call_...`) with descriptions and kind badges (`Shell`, `SQL`, `Search`, `File`), removes duplicate lines, and expands with a copy button.
- **TurnMinimap** adds a vertical tick rail on the left edge of the chat feed when a track has 2 or more turns. Hover to preview older prompts and click to jump directly to them.

## Token & Model Usage

Mellon reads local telemetry from:

- OpenCode (`~/.local/share/opencode/opencode.db`)
- GitHub Copilot (`~/.copilot/session-store.db`)
- Codex (`~/.codex/sessions/**/*.jsonl`)
- Claude Code (`~/.claude/projects/`)

The Usage modal reports **Processed tokens**, **Cached input**, **Uncached input**, and **Output** (`OpenCode` and `Claude` treat `inputTokens` as uncached directly; OpenAI-style providers subtract `cachedReadTokens`), plus a token-over-time chart and **Model** / **Hour** (`Day`) breakdown.

## Themes, Status & Inspector

- **True Dark** (`#000000`) is the default dark preset alongside T3 Chat, Grove, Ocean, Ember, and Iris. Each preset has its own tinted light palette scoped to `:root:not(.dark)`.
- Composer pickers (**Runtime**, **Reasoning effort**, **Session mode**) use themed Base UI `Select` popups.
- The top-right status dot shows green (connected), red (not installed or auth needed), or pulsing amber (checking).
- The **Wire inspector** lives under **Settings → Tools & Info** (or `⌘/Ctrl + J`).

## Desktop App (Electron)

`electron/main.cjs` starts Next.js on a free local port and opens a 1480×940 window with `public/brand/app-icon.png`. On Linux hosts that export `ELECTRON_RUN_AS_NODE=1`, the npm scripts unset it automatically.

For Wayland/X11 dock integration, `electron/main.cjs` sets `app.setName("Mellon")` and `app.setDesktopName("mellon.desktop")`, matching `StartupWMClass=Mellon` in `~/.local/share/applications/mellon.desktop`.
