# Features

## First launch, tour, and learner profile

On first launch, **Welcome to Mellon** shows a sample tutoring exchange.
Choose **Show me around** to follow the tour in the workspace.

1. Choose **Use example** to fill the empty prompt. Edit the question before you send it.
2. Pick a study mode. You can also type `/` in an empty prompt to switch modes.
3. Choose a model. If you need to connect one, open **Agents** for install and sign-in instructions or **Providers** for a local server or API key. Close settings to resume the tour.
4. Find **New track** in the sidebar. Mellon saves each conversation as a separate track.
5. Open **Tools** for study packs and recall drills. Choose **Finish** to return to your question.

Press `Enter` in the prompt to send your question to the selected model.
To practice without a model, choose **Try an offline exercise** on the welcome screen.
**Set up Mellon** lets you pick a default study mode, agent, and theme. Analytics are optional and off by default.

Choose **Skip for now** or press `Esc` to dismiss the welcome screen. Mellon remembers that choice and leaves existing tracks and drafts open on launch.
To return, choose **Take a tour** below an empty prompt or **Settings → Learning → Replay tour**.
You can also search for `walkthrough` with `⌘K` on Mac or `Ctrl+K` on Windows or Linux.

Returning learners can resume a track or review due questions below the
composer. Open **Focus topics** in the sidebar to start a new track from a
saved interest. Use the paperclip to attach files or link a project folder.
Study packs and project tools are available under **Tools**.

If an agent needs sign-in or a model probe fails, Mellon keeps your typed topic
intact while you recheck the connection or pick another model. The model picker
highlights models returned by a successful live probe as **Recommended**.

To edit your learner profile (focus topics, background level, analogy
preferences, friction level, default learning mode, response style, and custom
instructions), open **Settings → Learning**. Mellon adds the profile prompt to
HTTP provider requests and to each new ACP session.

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
doesn't rewrite the conversation history. When you return, a continuation card
derived from saved turns, drafts, Reader sections, and live labs lets you jump
back in with one click.

The sidebar offers **All**, **Unfinished**, and **Recent** filters, stacks
provider icons on tracks that used multiple agents, and hides repeated agent
labels when all tracks share one runtime. Workspace hydration loads track
metadata upfront and lazily hydrates individual track turns on demand via
`GET /api/workspace/tracks/[trackId]`.

Start with one of six learning modes (`/explain`, `/plan`, `/feynman`, `/quiz`,
`/code`, or `/crucible`). You can choose a model before your first message.
Once the conversation starts, you can choose a runtime, model, reasoning effort,
and session mode in the composer, inspect turn details inline, or switch a
track's runtime via the **Agent handoff** dialog (which lets you toggle recent
context, mastered concepts, and the latest failed prompt, and edit the handoff
summary before priming the new session). Press `Cmd/Ctrl+S` to stash or pop a
draft message in the composer.

You can retry a completed turn with the selected runtime and model. To try a
different approach and keep the original conversation, fork the track from
an earlier turn (marked with a non-truncating **Fork** badge), or use the
**Track destination** picker to switch between tracks with live provider and
project indicators while keeping drafts intact.

### Editable track roadmaps

For multi-step study goals, `TrackRoadmap` renders a collapsible inline
roadmap inside the track showing progress (`done / total`), the current step,
upcoming steps, and optional detours. Select **Edit roadmap** (disabled while
streaming) to open `RoadmapEditor`, where you can update the goal, mark a step
as current (earlier steps count as complete), add/remove/reorder steps, move
steps to optional with **Skip** / **Restore**, or select **Complete current**.

Edits are saved on the turn as `roadmapOverride` (`src/lib/roadmap.ts`), so
they persist across reloads, forks, and provider switches. Subsequent tutor
turns advance the roadmap at most one step per `"roadmap":"advance"` update
(ignoring updates marked with a `gap` outcome). When no learner edit exists,
Mellon moves matching legacy spaced-review lists out of core steps into
optional study.

If saving a workspace, draft, or preference change fails, Mellon shows a
recovery banner with **Copy unsaved work**, **Download unsaved work**, and
**Retry save**.

## Knowledge graph, FSRS v5, & FIRe triage

Open the knowledge graph from the sidebar, the conversation header, or
`Cmd/Ctrl+K`. The graph can show one track or all saved knowledge. It starts in
2D and has a 3D option, plus a prioritized **Study queue** view.

Concepts use four mastery states: `introduced`, `practiced`, `mastered`, and
`gap`. Mellon extracts concepts and pre-baked recall prompts from hidden
`<mellon-concepts>` metadata in tutor responses and stores them in SQLite
(`knowledge_concepts`, `knowledge_edges`, `recall_prompts`) alongside an atomic
`~/.mellon/knowledge-graph.json` mirror with cross-window synchronization.

Recall scheduling uses **FSRS v5** (`stability`, `difficulty`, power-law
`retrievability`) combined with **Fractional Implicit Repetition (FIRe)** along
`prerequisite` edges: passing an advanced concept propagates fractional credit
down to its prerequisites and clears overdue prerequisite debt automatically.
When multiple concepts are due, Mellon compresses the backlog into a unified,
project-scoped **Frontier Triage** review queue (`GET /api/review/triage`,
`POST /api/review/grade`) with resumable Micro-Drill batches. Concept details
are evidence-led, distinguishing self-ratings (`Self-rated recall` / `Self-rated
gap`) from demonstrated tutor evidence (`Recalled from memory`, `Applied in a
new example`, `Misconception`). Self-rated recall checks cap automatic mastery
at `practiced`; `mastered` requires verified transfer evidence.

### Closed-loop KG-RAG tutor memory & epistemic calibration

Every live tutoring turn automatically queries the SQLite Knowledge Graph
(`src/lib/learner-memory.ts` → `src/lib/acp/turn-service.ts`) to inject a
compact learner-memory brief: concepts matching the prompt, 1–2 hop mastered
prerequisites, active gaps, decaying prerequisites (`<80%` retrievability), and
overconfident blind spots.

The **Study queue** tab in the Knowledge Graph also surfaces **Epistemic
Calibration** (`GET /api/calibration`), tracking your Brier-derived calibration
score, overconfidence rate across confidence buckets (`Guess`, `Shaky`, `Solid`,
`Bet money`), and ranked high-confidence misses so drills target illusions of
competence first.

### Evidence-based assessment recovery

When loading the study graph, `recoverAssessments`
(`src/lib/recover-assessments.ts`) repairs unassessed evidence entries in place
from saved turn history when a matching hidden `"outcome"` concept block exists
on an inherited or first turn. It never creates new nodes, restores deleted
work, or awards historical mastery from retrospective tutor assertions.

## Real-Repo Flight Simulator

Open **Flight Simulator** from the header, empty state, or `Cmd/Ctrl+K` to
drill directly on a registered git repository without touching your
working tree or `HEAD`:

- **Live Sabotage:** clones your repo into an ephemeral detached `git worktree`
  under `os.tmpdir()/mellon-flights/<id>`, confirms the baseline test suite
  passes (Verified Solvability Gate), injects a semantic bug (boundary
  off-by-one, comparator flip, guard inversion, min/max swap) that
  deterministically fails the real test suite, and hides the sabotage diff until
  you diagnose and fix it.
- **Surgical Reconstruction:** erases a load-bearing function body behind a
  failing stub so you rebuild it from first principles against the repo's real
  compiler and tests.
- **AI-Diff Red-Team:** loads your working-tree diff (or `HEAD~1..HEAD`) and
  hands it to `/crucible` so you have to defend edge cases and failure modes in
  recently changed code before merging.

Passing a real test run inside Flight Simulator automatically records
compiler-verified `transferred` mastery (`rating: 4`, `verifiedTransfer: true`)
in the SQLite Knowledge Graph and propagates FIRe credit to prerequisite nodes.
Aborting unmasks the original diff and logs calibration telemetry before
unlinking the ephemeral `node_modules` symlink and pruning the worktree.

## Study & Crucible Packs and Scar-Tissue Cards

Open **Study & Crucible Packs** from the empty state, header, or `Cmd/Ctrl+K`
to launch one of 10 built-in packs: 2 beginner starter packs (**Will everyone
fit?** and **Check a grocery receipt**) and 8 flagship Crucible packs (such as
Replicated State Log, Tiled SRAM Attention, Burst-Safe Rate Limiter, LSM-Tree,
React Hooks, Congestion Control, Crash-Safe Page Cache, and Lock-Free Ring
Buffer). Use **Manage packs** to separate authoring, editing, and importing
custom `.mellon-pack.json` bundles (`/api/packs`) from studying. Blind Crucible
packs keep canonical terminology quarantined in previews until Phase 3
unmasking.

Open **Export Crucible Scar-Tissue Card** from the header or `Cmd/Ctrl+K` to
preview and download a dynamic SVG or PNG card of a track's generational
lineage (`v0 → kill trace → vK → canon`), or export the track itself as a
portable `.mellon-pack.json`.

## Split-pane Mnemonic Reader & AI History Audit

Toggle the resizable split-pane **Reader** from the header or `Cmd/Ctrl+K` to
study a registered project file, a local PDF chosen via **Choose local PDF**
(multipart upload up to 25 MB, extracted via bundled `unpdf`, `pdftotext`, or
Python fallback), an arXiv paper (`arxiv.org/abs/...` auto-resolved to arXiv
HTML with extracted title/author metadata, protected TeX math, and inline
trusted raster figures plus source links for object/SVG figures), a public
article URL, or pasted notes/code side-by-side with the tutor
(`/api/reader/load`). Project file listing runs server-side (`query`, `pdfOnly`,
`limit`, scanning up to 10,000 entries) with **Show more** pagination (60
initial matches, +100 per click). Sections use content-hashed IDs, each carries
an anchor (`§2`, page number, or `file.ts:L1-L48`) and one-click **Quiz
checkpoint**, **Teach-back**, and **Crucible** buttons, and pending checkpoints
are preserved across source switches with replacement confirmation. The Reader
saves your visible section so you can resume where you left off, and passing a
checkpoint verifies that section only when the tutor records grounded, gap-free
recall or transfer evidence (scoped per project root hash).

Use **Audit ChatGPT / Claude export** in `Cmd/Ctrl+K` to parse an exported
`conversations.json` 100% locally in the browser, rank multi-word technical
phrases and recurring topics across threads, and seed them into your Knowledge
Graph or triage drill.

## Sandboxed Micro-Simulations, `// TODO(human)`, & Live Labs

Mellon's Markdown renderer natively turns three interactive surfaces into
hands-on learning widgets inside the feed:

- ```` ```mellon-sim ```` (or `html-sim`): renders an interactive HTML/SVG/JS
  simulation inside a locked-down `<iframe sandbox="allow-scripts">` with strict
  no-network CSP (`default-src 'none'`).
- `// TODO(human)` / `# TODO(human)` markers inside code blocks (full-line or
  inline trailing): turns static code into editable fill-in slots with a
  one-click **Submit to tutor** handoff.
- ```` ```mellon-lab ```` and Pack Live Labs: runs editable `v0 → vK`
  implementations against a deterministic referee harness — JavaScript/TypeScript
  inside an isolated zero-network, no-`unsafe-eval` iframe sandbox with a
  2-second timeout, and Python 3 via `POST /api/labs/run` (`MELLON_PYTHON_BIN`
  or per-project virtualenv selection via `GET /api/labs/venvs`). Labs save
  tested runs so you can compare the last two runs and support progressive hint
  gating (`hints`, `noHints`, `hintsUnlockAfter`): hints unlock after the first
  failed attempt by default, or after 3 failed attempts when `noHints: true`.

## Menu-Bar Micro-Drill & Quick Capture

In the Electron desktop app, Mellon adds a system tray icon and frameless
popover window (`/micro-drill`) backed by pre-baked SQLite recall prompts:

- **`Cmd/Ctrl+Shift+M`** (global in Electron, or in-app): opens a 60-second
  active-recall drill with confidence calibration before reveal, FSRS rating,
  and FIRe feedback.
  - **Code / Prose editor mode:** `MicroDrillSurface` auto-selects **Code**
    mode for implementation prompts (`isImplementationPrompt` in
    `src/lib/drill-mode.ts`) and **Prose** mode otherwise; switch anytime with
    the **Answer format** toggle. Code mode uses a monospace editor with
    spellcheck and autocorrect disabled, `Tab` / `Shift+Tab` 2-space
    indent/outdent (preserving selected lines), `Ctrl+M` to focus the active
    **Answer format** toggle, and `Cmd/Ctrl+Enter` to reveal. Prose mode
    reveals on `Enter` and inserts a newline on `Shift+Enter`.
  - **Hint toggle:** prompts with a hint show an expandable **Hint** /
    **Hide hint** toggle above the editor.
  - **Workspace handoff:** click **Open in `/code`** / **Deep quiz** (or press
    `Cmd/Ctrl+O`) to continue in `/code` for implementation prompts or `/quiz`
    for other recall prompts.
- **`Cmd/Ctrl+Shift+C`**: captures clipboard text via Electron IPC
  (`mellon:take-clip`, never placed in URLs) into the SQLite Quick Capture
  inbox (`/api/captures`) so confusing errors or snippets can be studied later.

Both the 60s Micro-Drill and Quick Capture inbox are also available in-app via
`Cmd/Ctrl+K`.

## Notes, search, and export

Press `Cmd/Ctrl+K` to search tracks and turns, open study notes or the knowledge
graph, or export the current track as Markdown. As you type, the palette
queries `POST /api/search` (keeping search text out of URLs; `GET /api/search`
remains available) across three sources.

- Track titles, prompts, and answers. Mellon updates the SQLite FTS5 index
  (schema v2, `search_fts` table) on each save, indexing only changes. If
  FTS5 is unavailable, search falls back to a LIKE scan.
- Markdown notes in `~/.mellon/notes/` and each registered project's
  `.mellon/notes/` directory.
- Concepts in `~/.mellon/knowledge-graph.json`.

Results appear under **Full-text search** in the palette and jump to the track,
turn, Notes drawer, or Knowledge Graph.

The HTTP tool `save_note` writes Markdown scoped to the active project under
`<project>/.mellon/notes/` (or `~/.mellon/notes/` in the general workspace) and
collision-safely adopts stray study-lane notes. Clicking note links in tutor
answers opens the target note directly in the **Notes** drawer. The Notes
drawer can filter notes by title or content and delete Markdown notes
(`DELETE /api/projects/notes`), which also removes them from the FTS5 search
index.

## Rich answers and tool calls

Mellon renders GitHub-Flavored Markdown, syntax-highlighted code, and LaTeX
(including math-enabled code blocks). Code blocks include copy, wrapping, and
font-size controls. Open code fences close automatically while a response
streams. Local raster images referenced in answers stream through `/api/media`
and can be marked up in the built-in **Image Annotator** (pen, arrows, lines,
rectangles, ellipses, text, undo/redo) and attached directly back to the
composer.

Each tool call appears as a chip with a description and a label. ACP v2
events include **Subagent** and **Background shell** calls. Expand a chip
to inspect or copy its payload.

## Usage, quota guard, and review

The Usage dialog shows token totals and breaks them down by model and time
when local records are available from OpenCode, GitHub Copilot, Codex, or
Claude Code. When Codex is active, Mellon polls `GET /api/acp/codex-quota` and
displays remaining window quota and reset times above the composer, highlighting
low-quota windows (`<= 10%`) and detecting rate-limit/quota errors.

You can reschedule a snoozed track for review in one, three, or seven days.

## Experimental Labs (`Settings → Labs`)

Opt-in experimental features (all off by default, persisted in preferences):

- **Economy mode:** sends turns with lower reasoning effort (`minimal`/`low`),
  avoids priority/fast speed tiers, and adds a concise, tool-frugal tutor hint.
  While active, an **Economy mode** banner above the composer offers a one-turn
  **Full effort once** override or quick disable.
- **Blind recall:** hides the concept title and hint button in Micro-Drill until
  you commit an attempt, with a one-click **Reveal context** escape hatch.
- **Closed-book Reader:** temporarily conceals the active section in the
  split-pane Reader during Quiz, Teach-back, or Crucible checkpoints, revealing
  automatically afterward or on an explicit **Peek at section**.

## Runtime inspector and resource monitor

Press `Cmd/Ctrl+J` to open the ACP wire inspector. It shows JSON-RPC frames
and polls `/api/acp/resources` for heap usage, the resident set size (RSS) of
the main and child processes, and each persistent ACP runtime's PID and RSS.

## Appearance and accessibility

The default preset is **Mellon** (light mode). Other presets include **Slate**,
**True Dark**, **T3 Chat**, **Grove**, **Ocean**, **Ember**, and **Iris**. Change presets,
create or edit custom themes (with automatic contrast checks), adjust theme mode
(light, dark, or system), border contrast, reading width, reading font (installed
system fonts or uploaded `.woff2`/`.woff`/`.ttf`/`.otf` files), and code font
settings under **Settings → Appearance**. (`Alt+T` toggles light/dark mode on
built-in presets; custom themes use fixed colors.)

Select **Custom** to use a previously uploaded reading font immediately.
Open **Settings → Updates** to read the bundled release notes offline.
**Settings → Tools & Info** shows diagnostics, the installed version, and
update controls.

The chat follows the latest turn until you scroll away. Select **Jump to
latest** to resume. Drag the sidebar's right edge to set its width between
200 and 480 pixels. Double-click the handle to reset it. Closing dialogs and
the mobile navigation drawer restores focus to their triggers, and visible
focus rings are verified across all eight light and dark presets.

URL navigation state is restricted to allowlisted enum values (`panel`,
`packDifficulty`, `graphView`, `graphMastery`, `graphScope`) so local paths,
search queries, prompts, and track titles are never written to URLs.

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
**Settings → Tools & Info**.

Use `Ctrl` or `Cmd` with `+` or `=` to zoom in, `-` to zoom out, and `0` to
reset. Zoom ranges from 70% to 160%.

Shortly after launch, packaged builds check for updates through
`electron-updater`. Open **Settings → Tools & Info** to **Check for update**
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

## Recall review and weekly review

Choose **Review due concepts** or **Open 60s Micro-Drill** in `Cmd/Ctrl+K` to
quiz yourself on concepts due for review. Scheduling uses a unified,
project-scoped queue driven by **FSRS v5** retrievability and **FIRe**
prerequisite propagation, with resumable Micro-Drill batches.

The graph shows the tutor’s assessment alongside your answer in the original
conversation. Mellon promotes a concept to `mastered` automatically only after
verified transfer evidence on a new example.

Open **Study tools → Weekly review** to inspect the last seven days for the
active project (or all projects): verified applications in a new setting
(including delayed transfer after at least 7 days), recurring gaps/misconceptions,
open questions, and one-click prompts to practice a new application. The
**Local counts** section stores only UTC dates and aggregate totals in
`localStorage` (`mellon-learning-counts:v1`), never leaves your device, and can
be reset anytime without deleting study history.

### Checkpoint retention

Run `pnpm prune:checkpoints <project directory>` to list hidden checkpoints
older than 30 days without a track or turn association. Add `--apply` to
remove the listed refs. Checkpoints linked to learning turns and snapshots
taken immediately before a revert are preserved.
