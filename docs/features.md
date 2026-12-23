# Features

## First-run walkthrough and learner profile

The first-run walkthrough explains Mellon's learning modes, collects the topics
and tutoring style you prefer, and builds a personal system prompt. Edit the
profile or replay the walkthrough under **Settings → Learning**.

The profile can store focus topics, background level, analogy preferences,
friction level, default learning mode, response style, and custom instructions.
Mellon adds the profile prompt to HTTP provider requests and to each new ACP
session.

## Projects and saved tracks

Add a local folder from **Projects** in the sidebar. Mellon scans the folder for
instruction and skill files, then uses them in ACP sessions and HTTP provider
prompts.

Mellon recognizes `AGENTS.md`, `CLAUDE.md`, `SKILLS.md`, `skills.md`,
`GEMINI.md`, `README.md`, and `SKILL.md` files under common agent skill folders.
The server registers project paths and checks them before project and ACP
routes use them.

Selecting a project filters the **Tracks** list and sets the working directory
for supported tools. Tracks are stored in local SQLite (`~/.mellon/mellon.db`,
override with `MELLON_DB_PATH`) with one-time import of legacy
`<project>/.mellon/tracks.json` files. Move a track between a project and the
general workspace from its actions menu.

## Tracks, drafts, and study tools

Tracks are created when you send the first prompt. If you switch away from an
unsent prompt, Mellon saves it as a draft. Draft storage is separate from
conversation history so typing does not rewrite the full track.

Mellon includes five learning modes: `/explain`, `/plan`, `/feynman`, `/quiz`,
and `/code`. The empty-track screen keeps runtime and model controls out of the
way. After the conversation starts, choose a runtime, model, reasoning effort,
and session mode from the composer.

Completed turns can be retried with the selected runtime and model. Fork a track
from an earlier turn to explore a different path without losing the original.

## Knowledge graph

Open the knowledge graph from the sidebar, the conversation header, or
`Cmd/Ctrl+K`. The graph can show one track or all saved knowledge. It starts in
2D and has a 3D option.

Concepts use four mastery states: `introduced`, `practiced`, `mastered`, and
`gap`. Mellon extracts concepts from hidden `<mellon-concepts>` metadata in
tutor responses. You can add concepts and change their mastery state manually.
The graph links concepts to their tracks and supporting turns.

## Notes, search, and export

Use `Cmd/Ctrl+K` to search tracks and turns, open study notes, open the knowledge
graph, or export the current track as Markdown. Typing in the palette queries
`GET /api/search?q=...`, which searches:

- the SQLite FTS5 index over track titles and turn prompts/answers (schema v2
  `search_fts` table, synced incrementally on workspace saves; falls back to a
  LIKE scan when FTS5 is unavailable),
- Markdown notes in `~/.mellon/notes/` and registered projects'
  `.mellon/notes/`, and
- concept nodes from `~/.mellon/knowledge-graph.json`.

Results appear under **Full-text search** in the palette and jump to the track,
turn, Notes drawer, or Knowledge Graph.

The HTTP tool `save_note` writes Markdown under `<project>/.mellon/notes/` or
`~/.mellon/notes/`. The Notes drawer can filter notes by title or content.

## Rich answers and tool calls

Mellon renders GitHub-Flavored Markdown, syntax-highlighted code, and LaTeX.
Code blocks include copy, wrapping, and font-size controls. Open code fences
close automatically while a response streams.

Tool calls appear as readable chips with descriptions and kind labels, including
**Subagent** and **Background shell** chips parsed from ACP v2 events. Expand a
chip to inspect or copy its payload.

## Usage and review

The Usage dialog reads local telemetry from OpenCode, GitHub Copilot, Codex, and
Claude Code. It reports token totals and model and time breakdowns when those
local records are available.

Snoozed tracks can be rescheduled for review in one, three, or seven days.

## Runtime inspector and resource monitor

`Cmd/Ctrl+J` opens the ACP wire inspector. Alongside the JSON-RPC frames it shows
a live resource snapshot polled from `/api/acp/resources`: main and child
process RSS, heap usage, and each persistent ACP runtime's pid and RSS.

## Appearance and accessibility

The default preset is **Slate (T3)**. Other presets include **True Dark**,
**T3 Chat**, **Grove**, **Ocean**, **Ember**, and **Iris**. Change presets,
theme mode, reading width, and code font settings under **Settings →
Appearance**.

Settings groups related controls under **Learning**, **Appearance**, **Models &
Agents**, **Shortcuts**, and **System & About**. The last section includes
diagnostics, desktop notifications, runtime registry overrides, wire inspector,
app version, changelog, and update controls.

The chat feed stays pinned to the latest turn until you scroll away. Use **Jump
to latest** to return. The sidebar can be resized from 200 to 480 pixels; drag
its right edge or double-click the handle to reset it.

## Security, diagnostics, and remote access

- **Local-first API guard.** `src/middleware.ts` rejects missing/foreign `Host`
  headers, cross-site `Sec-Fetch-Site`, and cross-origin `Origin` on every
  `/api/*` route. Non-loopback hosts are rejected unless a session token is
  configured and supplied.
- **Per-launch session token.** Set `MELLON_SESSION_TOKEN` to require a token
  on API calls (`Authorization: Bearer`, `x-mellon-token`, or the httpOnly
  `mellon_session` cookie). Electron sets the cookie before loading the window.
  For remote access, visit `https://<host>/?token=<token>` once: the middleware
  stores the httpOnly cookie and redirects to `/` without the query string.
- **Provider secrets off the browser.** API keys live in the OS keychain or
  encrypted `~/.mellon/secrets.enc`; `/api/secrets` reports only whether a key is
  configured. Legacy localStorage keys are migrated and stripped.
- **Diagnostics.** Rolling logs at `~/.mellon/logs/mellon.log` (1 MB × 3 by
  default; `MELLON_LOG_DIR`, `MELLON_LOG_MAX_BYTES`, `MELLON_LOG_KEEP_FILES`)
  power `GET /api/diagnostics` and **Copy diagnostics** in Settings.

## Desktop app

Run `pnpm app:dev` for development or `pnpm app` for a production Electron
build. The desktop app uses a deterministic loopback port (`3933`), persists its
window bounds and zoom level, and supports native desktop notifications
(toggle under **Settings → System & About**).

Use `Ctrl` or `Cmd` with `+` or `=` to zoom in, `-` to zoom out, and `0` to
reset. Zoom ranges from 70% to 160%.

Packaged builds check `electron-updater` shortly after launch and expose
**Check for update** / **Restart to update** in **Settings → System & About**.
Development builds report auto-update as unsupported and keep the manual GitHub
Releases check.

## MCP passthrough gateway

External MCP clients can connect to `POST /api/mcp` (JSON-RPC 2.0 over HTTP) to
list and call Mellon's built-in tools. Pass `?cwd=<registered project>` to anchor
file tools to a project and `?sessionMode=plan|default|accept-edits` to unlock
write/shell tools; the default is `plan` (read-only). See
[Runtimes & Providers](runtimes.md#mcp-passthrough-gateway).

## Workspace recovery

When a browser refreshes or disconnects, Mellon can replay turn events while
the server and provider keep running. If the server stops mid-turn, Mellon
restores saved output and marks the turn as interrupted when it next opens.
An interrupted turn can be continued with a new prompt. Mellon does not
automatically send the original prompt again.

If SQLite reports corruption, close every Mellon window and stop the workspace
server before restoring a backup. From a repository checkout, run
`pnpm restore:workspace <database path> <backup path>`. For the default
workspace, the database is `~/.mellon/mellon.db`. Backups include
`mellon.db.bak` from a previous successful database open and the dated
migration snapshots in `~/.mellon/backups/`. The command checks that the
backup is a compatible Mellon database and preserves a copy of the database
it replaces.

### Move a workspace to another machine

With Mellon closed, run
`pnpm transfer:workspace export <workspace directory> <archive>`. Copy the
archive to the other machine, then run
`pnpm transfer:workspace import <archive> <new workspace directory>`.
Set `MELLON_HOME` to the imported directory before launching Mellon. If
`MELLON_DB_PATH` is set on the destination, point it at the imported
`mellon.db`.

The archive includes tracks, drafts, saved turn events, the learner profile,
the knowledge graph, and global notes. Reopen project folders on the new
machine and move their tracks as needed. Project folders, project notes,
machine-specific settings, and keychain credentials stay on the source
machine.

## Recall review

Open the command palette and choose **Review due concepts** to start a quiz on
concepts scheduled for review. Mellon starts with a one-day interval and
increases it after successful reviews. A recorded recall gap restarts the
interval. The graph shows the tutor’s assessment alongside the conversation
where the learner answered. Automatic mastery requires evidence that the
learner applied a concept to a new example.

### Checkpoint retention

Run `pnpm prune:checkpoints <project directory>` to list hidden checkpoints
older than 30 days without a track or turn association. Add `--apply` to
remove the listed refs. Checkpoints linked to learning turns and snapshots
taken immediately before a revert are preserved.
