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
