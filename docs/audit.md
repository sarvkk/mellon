# Release readiness review

Review date: 2026-12-22. Reviewed the working tree against commit `45a23b7`,
including the app, Electron shell, release workflow, and user-facing docs.

## Verification

These checks passed:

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

The current source includes a loopback and same-origin API guard, a server-side
project path registry, provider-host checks for environment API keys, and
loopback-only URLs for local providers. Project file operations check path
containment, and `web_fetch` validates resolved addresses and redirects before
following them.

ACP permission requests reach an approval card instead of being auto-approved.
The Electron shell blocks external top-level navigation, denies Chromium
permission requests, and escalates server shutdown from `SIGTERM` to
`SIGKILL`.

The unit tests cover provider key binding, local provider URL validation,
symlink containment and edit replacement text, shortcut matching, track export,
changelog parsing, learner prompt generation, and knowledge graph mastery
rules. They do not replace integration or desktop smoke tests.

## Remaining release limits

- The release workflow is manual. Check [the release guide](releases.md) before
  creating the first release tag.
- Packaging is configured for Linux AppImage and Debian installers. This review
  ran `pnpm build`, not `pnpm package`; installer artifacts were not built.
- GitHub Releases checks are manual. The app does not download or install
  updates.
- The main page, Settings sheet, and sidebar remain large components. Splitting
  them is follow-up work, not a release gate.
- No live browser or Electron UI smoke test was run as part of this review.

## Release status

The test, typecheck, lint, and production-build gates pass. No code change in
this review was pushed or tagged. The repository is ready for a conventional
commit and GitHub push; use the release guide's baseline procedure before
running the release workflow.

---

# Phase 4 & 5 follow-up review

Review date: 2026-12-23. Verified the uncommitted Phase 4 (hardening) and
Phase 5 (distribution/platform) work on the same working tree.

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

## What the new coverage exercises

- API-level Playwright specs cover `/api/search` (workspace FTS indexing and
  query validation), `/api/mcp` (initialize, notification 202, plan-mode tool
  list, `read` tool call, unregistered `cwd` rejected with 403), and
  `/api/acp/agents` (override persistence and reset to base config).
- Unit tests cover ACP v2 event parsing, resource monitor sampling, registry
  merging, WSL spawn wrapping, SQLite FTS5 with LIKE fallback, notes/concepts
  search, the MCP JSON-RPC handler, and updater state descriptions.
- Desktop notifications, encrypted/OS-keychain provider keys, session-token
  auth, rolling logs, and diagnostics are covered at the helper level; the
  Electron smoke script runs in CI under a display/xvfb.

## Issues found and fixed during verification

- Hyphenated/dotted FTS queries (for example `sql.js-fts5`) were reduced to a
  single concatenated prefix term and missed indexed rows. `buildFtsMatchQuery`
  now splits punctuation into separate prefix terms.
- The MCP gateway had no default working directory, so filesystem tools failed
  unless the caller passed `?cwd=`. It now falls back to `ACP_DEFAULT_CWD` or
  the server working directory while still rejecting unregistered explicit
  `cwd` values.

## Remaining limits

- `pnpm package` (electron-builder installers) and the signed release matrix
  were not run locally; artifacts are built in CI.
- The Electron smoke test was not run locally because this host has no display
  server/xvfb.
- The Vite+ SPA migration stays deferred per
  [ADR 0001](adr/0001-vite-plus-spa-evaluation.md).
- Nothing in this batch was committed, pushed, or tagged.
