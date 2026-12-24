# Release readiness review

The 2026-12-22 review compared the working tree with commit `45a23b7`.
It covered the app, Electron shell, release workflow, and user-facing docs.

## Verification

| Check | Result |
| --- | --- |
| `pnpm test` | 8 tests passed |
| `pnpm typecheck` | Passed |
| `pnpm lint` | Passed with no lint errors |
| `pnpm build` | Production build and standalone asset copy passed |
| `pnpm audit --prod` | No known vulnerabilities |

`pnpm lint` uses `next lint`, which Next.js 15.5 marks as deprecated. Move to
the ESLint CLI before upgrading to Next.js 16.

The dependency audit found vulnerable transitive versions of PostCSS and
KaTeX. Workspace overrides now resolve both to patched versions.

## Reviewed safeguards

At the time of review, the API accepted only same-origin requests on
loopback hosts. The server checked project paths against its registry and
restricted file operations to the project directory. It sent environment
API keys only to the matching provider host and required loopback URLs for
local providers. Before following a request or redirect, `web_fetch` checked
the resolved address.

ACP permission requests required approval through a card in the UI.
Electron blocked external top-level navigation and denied Chromium
permission requests. If the server didn't stop after `SIGTERM`, Electron
sent `SIGKILL`.

The unit tests cover provider key binding, local provider URL validation,
symlink containment and edit replacement text, shortcut matching, track export,
changelog parsing, learner prompt generation, and knowledge graph mastery
rules. They do not replace integration or desktop smoke tests.

## Remaining release limits

- The workflow required a manual run. Check [the release guide](releases.md)
  before creating the first release tag.
- Packaging targeted Linux AppImage and Debian installers. The review ran
  `pnpm build` and skipped `pnpm package`, so it produced no installers.
- Users could check GitHub Releases manually. The app couldn't download or
  install updates.
- Splitting the large main page, Settings sheet, and sidebar components could
  wait until after release.
- The review didn't include a live browser or Electron UI smoke test.

## Release status

Tests, typechecking, linting, and the production build passed. The repository
was ready for a conventional commit and a push to GitHub. No changes from
this review were pushed or tagged. Follow the release guide's baseline
procedure before running the release workflow.

---

# Phase 4 & 5 follow-up review

The 2026-12-23 review covered the uncommitted Phase 4 (hardening) and
Phase 5 (distribution/platform) changes in the same working tree.

## Verification

| Check | Result |
| --- | --- |
| `pnpm test` | 47 tests passed |
| `pnpm typecheck` | Passed |
| `pnpm lint` | 0 errors (lint warnings remain in existing hooks/components) |
| `pnpm knip` | Passed (one configuration hint for `.css`) |
| `pnpm check` | Passed (typecheck + lint + knip + unit tests) |
| `pnpm build` | Passed with React Compiler enabled |
| `pnpm test:e2e` | 6 Playwright specs passed against the standalone server |
| `pnpm perf` | startup 805 ms, page 15 ms, turn TTFT 128 ms / total 286 ms, RSS 152.3 MB |

## New test coverage

Playwright tested three API routes.

- `/api/search` indexed the workspace for full-text search and validated queries.
- `/api/mcp` handled initialization, returned 202 for notifications, listed
  tools in plan mode, ran `read`, and rejected an unregistered `cwd` with 403.
- `/api/acp/agents` saved overrides and reset them to the base configuration.

Unit tests covered ACP v2 event parsing, resource sampling, registry merging,
WSL process launching, SQLite FTS5 and its LIKE fallback, note and concept
search, the MCP JSON-RPC handler, and updater state descriptions.

Tests for desktop notifications, encrypted file and OS keychain storage of
provider keys, session tokens, rolling logs, and diagnostics covered only the
helper functions. CI runs the Electron smoke script with a display or xvfb.

## Issues found and fixed during verification

- Searches for terms like `sql.js-fts5` missed indexed rows because the
  query builder joined words separated by dots or hyphens into one prefix.
  `buildFtsMatchQuery` now splits them into separate prefix terms.
- MCP file tools failed when callers omitted `?cwd=`. The gateway now uses
  `ACP_DEFAULT_CWD` or the server's working directory by default. It still
  rejects explicit `cwd` values that aren't registered.

## Remaining limits

- CI builds the installers. The local review skipped `pnpm package`
  (electron-builder installers) and the signed release matrix.
- The host had neither a display server nor xvfb, so the Electron smoke test
  couldn't run locally.
- The Vite+ SPA migration remains deferred under
  [ADR 0001](adr/0001-vite-plus-spa-evaluation.md).
- Nothing in this batch was committed, pushed, or tagged.
