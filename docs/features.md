# Features

## First-run walkthrough and learner profile

On first launch, Mellon introduces the learning modes and asks what you want
to study and how you like to learn. It uses your answers to build a personal
system prompt. To edit your profile or repeat the walkthrough, open
**Settings → Learning**.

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

Select a project to filter **Tracks** and set the working directory for
supported tools. Use a track's actions menu to move it between a project and
the general workspace.

Mellon stores tracks in a local SQLite database at `~/.mellon/mellon.db`.
Set `MELLON_DB_PATH` to use a different location. Mellon imports legacy
`<project>/.mellon/tracks.json` files once.

## Tracks, drafts, and study tools

Mellon creates a track when you send your first prompt. If you switch away
before sending it, Mellon saves a draft. It stores drafts separately so typing
doesn't rewrite the conversation history.

Start with one of six learning modes (`/explain`, `/plan`, `/feynman`, `/quiz`,
`/code`, or `/crucible`). Empty tracks hide the runtime and model controls.
Once the conversation starts, you can choose a runtime, model, reasoning effort,
and session mode in the composer. Press `Cmd/Ctrl+S` to stash or pop a draft
message in the composer.

You can retry a completed turn with the selected runtime and model. To try a
different approach and keep the original conversation, fork the track from
an earlier turn.

## Knowledge graph

Open the knowledge graph from the sidebar, the conversation header, or
`Cmd/Ctrl+K`. The graph can show one track or all saved knowledge. It starts in
2D and has a 3D option.

Concepts use four mastery states: `introduced`, `practiced`, `mastered`, and
`gap`. Mellon extracts concepts from hidden `<mellon-concepts>` metadata in
tutor responses. You can add concepts and change their mastery state manually.
The graph links concepts to their tracks and supporting turns.

## Notes, search, and export

Press `Cmd/Ctrl+K` to search tracks and turns, open study notes or the knowledge
graph, or export the current track as Markdown. As you type, the palette
queries `GET /api/search?q=...` across three sources.

- Track titles, prompts, and answers. Mellon updates the SQLite FTS5 index
  (schema v2, `search_fts` table) on each save, indexing only changes. If
  FTS5 is unavailable, search falls back to a LIKE scan.
- Markdown notes in `~/.mellon/notes/` and each registered project's
  `.mellon/notes/` directory.
- Concepts in `~/.mellon/knowledge-graph.json`.

Results appear under **Full-text search** in the palette and jump to the track,
turn, Notes drawer, or Knowledge Graph.

The HTTP tool `save_note` writes Markdown under `<project>/.mellon/notes/` or
`~/.mellon/notes/`. The Notes drawer can filter notes by title or content.

## Rich answers and tool calls

Mellon renders GitHub-Flavored Markdown, syntax-highlighted code, and LaTeX.
Code blocks include copy, wrapping, and font-size controls. Open code fences
close automatically while a response streams. Local raster images referenced
in answers stream through `/api/media` and can be marked up in the built-in
**Image Annotator** (pen, arrows, lines, rectangles, ellipses, text, undo/redo)
and attached directly back to the composer.

Each tool call appears as a chip with a description and a label. ACP v2
events include **Subagent** and **Background shell** calls. Expand a chip
to inspect or copy its payload.

## Usage and review

The Usage dialog shows token totals and breaks them down by model and time
when local records are available from OpenCode, GitHub Copilot, Codex, or
Claude Code.

You can reschedule a snoozed track for review in one, three, or seven days.

## Runtime inspector and resource monitor

Press `Cmd/Ctrl+J` to open the ACP wire inspector. It shows JSON-RPC frames
and polls `/api/acp/resources` for heap usage, the resident set size (RSS) of
the main and child processes, and each persistent ACP runtime's PID and RSS.

## Appearance and accessibility

The default preset is **Ocean** (light mode). Other presets include **Slate**,
**True Dark**, **T3 Chat**, **Grove**, **Ember**, and **Iris**. Change presets,
theme mode (light, dark, or system), reading width, reading font (installed
system fonts or uploaded `.woff2`/`.woff`/`.ttf`/`.otf` files), and code font
settings under **Settings → Appearance**.

Settings groups related controls under **Learning**, **Appearance**, **Models &
Agents**, **Shortcuts**, and **System & About**. The last section includes
diagnostics, desktop notifications, runtime registry overrides, wire inspector,
app version, changelog, and update controls.

The chat follows the latest turn until you scroll away. Select **Jump to
latest** to resume. Drag the sidebar's right edge to set its width between
200 and 480 pixels. Double-click the handle to reset it.

## Security, diagnostics, and remote access

On every `/api/*` route, `src/middleware.ts` rejects a missing `Host`, a
cross-site `Sec-Fetch-Site`, or a cross-origin `Origin`. A non-loopback host
requires a configured session token and a request that supplies it.

Set `MELLON_SESSION_TOKEN` to require a token on every API call. Clients can
use `Authorization: Bearer`, `x-mellon-token`, or the HttpOnly `mellon_session`
cookie. Electron sets the cookie before opening the window. For remote access,
visit `https://<host>/?token=<token>` once. The middleware sets the cookie and
redirects to `/`, removing the token from the URL.

Mellon stores API keys in the OS keychain or in the encrypted file
`~/.mellon/secrets.enc`. It migrates legacy keys and removes them from
localStorage. The `/api/secrets` endpoint reports only whether a key is set.

`/api/media` serves local raster images only from allowlisted roots (the active
workspace, `ACP_DEFAULT_CWD`, `~/.mellon`, registered projects, and known agent
artifact directories) with symlink resolution, a 25 MiB size cap, and
`X-Content-Type-Options: nosniff`. `/api/fonts` validates font magic bytes
before storing uploads (up to 10 MiB) under `~/.mellon/fonts/`.

**Copy diagnostics** in Settings and `GET /api/diagnostics` use the rolling
logs at `~/.mellon/logs/mellon.log`. By default, Mellon keeps three 1 MB files.
Set `MELLON_LOG_DIR`, `MELLON_LOG_MAX_BYTES`, and `MELLON_LOG_KEEP_FILES` to
change the directory, file size limit, and file count.

## Desktop app

Run `pnpm app:dev` for development or `pnpm app` for a production Electron
build. The app uses loopback port `3933` and remembers the window size,
position, and zoom level. Toggle desktop notifications under
**Settings → System & About**.

Use `Ctrl` or `Cmd` with `+` or `=` to zoom in, `-` to zoom out, and `0` to
reset. Zoom ranges from 70% to 160%.

Shortly after launch, packaged builds check for updates through
`electron-updater`. Open **Settings → System & About** to **Check for update**
or **Restart to update**. Development builds support only the manual GitHub
Releases check.

## MCP passthrough gateway

External MCP clients can list and call Mellon's tools through `POST /api/mcp`
(JSON-RPC 2.0 over HTTP). Use `?cwd=<registered project>` to choose the project
for file operations. Set `?sessionMode=plan|default|accept-edits` to control
access. The default mode, `plan`, is read-only. Both other modes enable writes
and shell commands. See [Runtimes & Providers](runtimes.md#mcp-passthrough-gateway).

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

Choose **Review due concepts** in the command palette to quiz yourself on
concepts due for review. Reviews start one day apart. Each successful review
lengthens the interval, and a recorded recall gap resets it to one day.

The graph shows the tutor’s assessment alongside your answer in the original
conversation. Mellon can mark a concept as mastered automatically only if
you've shown you can apply it to a new example.

### Checkpoint retention

Run `pnpm prune:checkpoints <project directory>` to list hidden checkpoints
older than 30 days without a track or turn association. Add `--apply` to
remove the listed refs. Checkpoints linked to learning turns and snapshots
taken immediately before a revert are preserved.
