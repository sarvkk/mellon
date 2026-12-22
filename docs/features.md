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
for supported tools. Tracks are stored in `<project>/.mellon/tracks.json`.
Move a track between a project and the general workspace from its actions menu.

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
graph, or export the current track as Markdown. Notes can be browsed and copied
from the in-app Notes drawer.

The HTTP tool `save_note` writes Markdown under `<project>/.mellon/notes/` or
`~/.mellon/notes/`. The Notes drawer can filter notes by title or content.

## Rich answers and tool calls

Mellon renders GitHub-Flavored Markdown, syntax-highlighted code, and LaTeX.
Code blocks include copy, wrapping, and font-size controls. Open code fences
close automatically while a response streams.

Tool calls appear as readable chips with descriptions and kind labels. Expand a
chip to inspect or copy its payload.

## Usage and review

The Usage dialog reads local telemetry from OpenCode, GitHub Copilot, Codex, and
Claude Code. It reports token totals and model and time breakdowns when those
local records are available.

Snoozed tracks can be rescheduled for review in one, three, or seven days.

## Appearance and accessibility

The default preset is **Slate (T3)**. Other presets include **True Dark**,
**T3 Chat**, **Grove**, **Ocean**, **Ember**, and **Iris**. Change presets,
theme mode, reading width, and code font settings under **Settings →
Appearance**.

Settings groups related controls under **Learning**, **Appearance**, **Models &
Agents**, **Shortcuts**, and **Tools & Info**. The last section includes usage,
the wire inspector, app version, changelog, and a manual GitHub Releases check.

The chat feed stays pinned to the latest turn until you scroll away. Use **Jump
to latest** to return. The sidebar can be resized from 200 to 480 pixels; drag
its right edge or double-click the handle to reset it.

## Desktop app

Run `pnpm app:dev` for development or `pnpm app` for a production Electron
build. The desktop app uses a stable loopback port and persists its window
bounds and zoom level.

Use `Ctrl` or `Cmd` with `+` or `=` to zoom in, `-` to zoom out, and `0` to
reset. Zoom ranges from 70% to 160%.
