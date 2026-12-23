# Releases and update logs

Mellon ships releases from `main`, with the changelog and installers for Linux,
macOS, and Windows built from that same commit. This document is the operator
guide: what a commit has to look like, what CI does with it, and how to undo it.

> **Status: parked.** The workflow runs only on manual `workflow_dispatch`.
> No local or remote tags exist. The workflow publishes only when it finds a
> Conventional Commit after the latest tag. Follow [First release](#first-release)
> to establish the version baseline before you run it.

## How it works

```
push to main  (manual workflow_dispatch while parked)
   │
   ├─ release plan (semantic-release dry run selects version)
   ├─ build matrix (ubuntu / macos / windows)
   │    ├─ pnpm typecheck && pnpm lint && pnpm test
   │    ├─ set package version to the selected release version
   │    ├─ pnpm build (Next standalone server)
   │    ├─ electron-builder --linux|--mac|--win --publish never
   │    └─ upload installers as workflow artifacts
   │
   ├─ release job (needs build)
   │    ├─ downloads all artifacts into release/
   │    ├─ semantic-release reads commits since the last tag
   │    ├─ verifies the calculated version matches the installers
   │    ├─ writes CHANGELOG.md + bumps package.json
   │    ├─ MELLON_PREBUILT=1 skips rebuilding in prepare step
   │    ├─ publishes the GitHub Release with all installers attached
   │    └─ commits CHANGELOG.md + package.json back to main with [skip ci]
   │
   └─ done
```

Release configuration

| File | Purpose |
| --- | --- |
| `.releaserc.json` | Plugin order, changelog format, cross-platform artifact globs |
| `scripts/release-plan.mjs` | Selects the release version before installers are built |
| `scripts/release-prepare.mjs` | Prepare hook: local build+package, or skip when `MELLON_PREBUILT=1` |
| `.github/workflows/release.yml` | Trigger, Linux/macOS/Windows build matrix, artifact handoff, permissions |
| `electron-builder.yml` | App contents, Linux AppImage/deb, macOS dmg/zip, Windows NSIS targets |

The release matrix requires macOS and Windows signing credentials. Configure
Apple notarization credentials for notarized macOS builds.

| Secret | Platform | Notes |
| --- | --- | --- |
| `MAC_CERTS_P12` / `MAC_CERTS_PASSWORD` | macOS | Base64 Developer ID Application `.p12` + password (`CSC_LINK`/`CSC_KEY_PASSWORD`) |
| `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | macOS | Notarization credentials |
| `WIN_CERTS_PFX` / `WIN_CERTS_PASSWORD` | Windows | Base64 code-signing `.pfx` + password |

The toolchain is pinned to Node 20-compatible majors (semantic-release 24.x and
its matching `@semantic-release/*` plugins) so the release job runs on the same
Node version the app supports.

## Packaging layout

`next.config.ts` sets `output: "standalone"`, so `pnpm build` emits a
self-contained server at `.next/standalone/server.js` (traced `node_modules`
plus copied `.next/static`, `public/`, `CHANGELOG.md`, `acp.config.json`, the
`sql.js-fts5` wasm fallback, and the WebSocket bridge via
`scripts/postbuild-standalone.mjs`). The Electron shell runs that server in
production and `next dev` in development. Only `.next/standalone`, `electron/`,
and `package.json` go into the installer; the repo's full `node_modules` never
does. macOS builds use `build/entitlements.mac.plist` for Hardened Runtime JIT
and library-validation allowances needed by Electron and spawned ACP agents.

`asar` is deliberately off: Next writes runtime caches next to `.next`, which
fails inside a read-only archive.

## Commit messages drive everything

Versions come from [Conventional Commits](https://www.conventionalcommits.org/).
The subject line is the only thing that matters:

| Commit | Release | Example |
| --- | --- | --- |
| `feat: ...` | minor (`0.1.0` → `0.2.0`) | `feat: add per-track token budgets` |
| `fix: ...` | patch (`0.2.0` → `0.2.1`) | `fix: keep ACP session alive on retry` |
| `perf: ...` | patch | `perf: cache binary probes for 60s` |
| `feat!: ...` or `BREAKING CHANGE:` footer | minor while `0.x`, major after `1.0` | `feat!: drop legacy provider config` |
| `chore:`, `docs:`, `style:`, `test:`, `refactor:`, `ci:` | **no release** | `chore: bump deps` |

A commit that does not parse as conventional is ignored by the analyzer, so a
typo means a skipped release rather than a wrong one. The fix is to amend and
push again.

Scopes are optional but show up in the changelog: `feat(acp): ...` becomes
`**acp:** ...` in the release notes.

## What a release produces

- Git tag `vX.Y.Z` on the commit that triggered it.
- `CHANGELOG.md` entry under that version, grouped by type.
- GitHub Release `vX.Y.Z` with:
  - `Mellon-X.Y.Z-x86_64.AppImage` (portable Linux build)
  - `Mellon-X.Y.Z-amd64.deb` (Debian/Ubuntu package)
  - `Mellon-X.Y.Z-<arch>.dmg` / `-mac.zip` (macOS)
  - `Mellon-Setup-X.Y.Z-<arch>.exe` (Windows NSIS installer)
  - `latest-linux.yml`, `latest-mac.yml`, `latest.yml` (electron-updater feeds)
- A follow-up commit `chore(release): X.Y.Z [skip ci]` that writes the changelog
  and version back to `main`. `[skip ci]` stops it from re-triggering the workflow.

The app reads `CHANGELOG.md` at runtime through `GET /api/release`, so
**Settings → System & About → About Mellon** shows the installed version and
release notes without a network call. Packaged builds also poll
`electron-updater` against the GitHub release feed shortly after launch and
offer **Check for update** / **Restart to update** in Settings; development builds
report auto-update as unsupported.

## First release

The release workflow needs a tag before the first release commit. Without one,
semantic-release may choose `1.0.0` for the first feature commit. To make the
first feature release `0.1.0`, use the current `main` commit as a `v0.0.0`
baseline, then create and push a feature commit:

```bash
git tag -a v0.0.0 -m "Release baseline"
git push origin v0.0.0
# Commit the release changes with a Conventional Commit subject, then:
git push origin main
```

Then run the **release** workflow from the Actions tab on `main`. The first
`feat:` commit after `v0.0.0` produces `v0.1.0`. Let semantic-release create
that release tag. Do not create `v0.1.0` yourself before the workflow runs,
because the workflow would find no unreleased commits.

## Local workflow

```bash
pnpm typecheck                 # same gate CI runs
pnpm package                   # next build + electron-builder → release/
pnpm package:dir               # unpacked build in release/linux-unpacked (fast)
pnpm release:dry               # semantic-release --dry-run: prints the version it would cut
```

`pnpm release:dry` needs `GH_TOKEN` in the environment and a clean checkout on
`main`. It makes no changes and publishes nothing.

Test the packaged app the same way a user would:

```bash
./release/Mellon-*-x86_64.AppImage --no-sandbox
```

On distros that restrict unprivileged user namespaces (Ubuntu 24.04+ with
AppArmor), Electron's sandbox fails to initialize and the AppImage exits with a
`chrome-sandbox` error. `--no-sandbox` works around it; the `.deb` installs a
`chrome-sandbox` helper that does not need the flag.

## Switching cadence

**Release every commit, even chores.** Add a catch-all rule to the analyzer in
`.releaserc.json`:

```json
["@semantic-release/commit-analyzer", {
  "preset": "conventionalcommits",
  "releaseRules": [
    { "breaking": true, "release": "major" },
    { "type": "feat", "release": "minor" },
    { "type": "*", "release": "patch" }
  ]
}]
```

Every push then bumps a patch at minimum, so `main` always has a matching
release. Expect a lot of `0.x.y` tags and a noisy releases page.

**Release only on tags.** This workflow uses semantic-release to create tags.
Do not trigger it on the tags it creates. To switch to a manually tagged
workflow, replace semantic-release with a build-and-publish job that consumes
the pushed tag.

## Rolling back a bad release

```bash
gh release delete v0.2.1 --yes --cleanup-tag   # drop the release and its tag
git revert <release-commit>                     # restore the previous version
```

Then fix forward with a `fix:` commit. Never move a published tag: anyone who
already downloaded the artifact keeps it, and the changelog would lie.

## Known gaps

- **Signing secrets are optional.** The matrix builds unsigned macOS/Windows
  artifacts unless the certificate/notarization secrets above are configured;
  macOS Gatekeeper and Windows SmartScreen warn on unsigned installers.
- **No commitlint gate.** Convention is enforced by consequence, not by a hook:
  a malformed subject silently produces no release.
- **React Compiler is enabled experimentally.** Run `pnpm perf` after dependency
  or component changes to catch regressions.
