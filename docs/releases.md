# Releases and update logs

Mellon builds the changelog and all Linux, macOS, and Windows installers
from the same commit on `main`.

> **Manual releases only.** Run the release workflow on `main` in GitHub
> Actions. The existing baseline is `v0.0.0` and the first release was
> `v0.1.0`. Leave both tags in place. The `platforms` input defaults to
> `linux-mac` (Linux + free ad-hoc signed macOS); choose `all` once Windows
> signing secrets are configured.

## How it works

```
workflow_dispatch on main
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
   │    ├─ generates release/SHA256SUMS.txt and attests artifacts (actions/attest@v4)
   │    ├─ semantic-release reads commits since the last tag
   │    ├─ verifies the calculated version matches the installers
   │    ├─ uses prepared notes or generates them and updates package.json
   │    ├─ MELLON_PREBUILT=1 skips rebuilding in prepare step
   │    ├─ publishes the GitHub Release with all installers attached
   │    └─ commits any remaining version and changelog changes with [skip ci]
   │
   └─ done
```

**Release configuration**

| File | Purpose |
| --- | --- |
| `release.config.mjs` | Plugin order, changelog format, `MELLON_RELEASE_BUMP` (`auto`/`patch`/`minor`) rules, cross-platform artifact globs |
| `scripts/release-plan.mjs` | Selects the release version before installers are built |
| `scripts/release-notes.mjs` | Uses a matching prepared `CHANGELOG.md` entry or generates notes from commits |
| `scripts/release-prepare.mjs` | Prepare hook: local build+package, or skip when `MELLON_PREBUILT=1` |
| `.github/workflows/release.yml` | Trigger, Linux/macOS/Windows build matrix, artifact handoff, permissions |
| `electron-builder.yml` | App contents, Linux AppImage/deb, macOS dmg/zip, Windows NSIS targets |

The macOS job builds **for free using ad-hoc code signing** (`scripts/package-mac.mjs`)
when no Apple Developer certificate is configured, and automatically switches
to Developer ID signing + notarization as soon as the Apple secrets below are
set. The Windows job still requires signing credentials.

| Secret | Platform | Notes |
| --- | --- | --- |
| `MAC_CERTS_P12` / `MAC_CERTS_PASSWORD` | macOS (optional) | Base64 Developer ID Application `.p12` + password (`CSC_LINK`/`CSC_KEY_PASSWORD`) |
| `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | macOS (optional) | Notarization credentials (used when `MAC_CERTS_P12` is set) |
| `WIN_CERTS_PFX` / `WIN_CERTS_PASSWORD` | Windows | Base64 code-signing `.pfx` + password |

The toolchain is pinned to Node 20-compatible majors (semantic-release 24.x and
its matching `@semantic-release/*` plugins) so the release job runs on the same
Node version the app supports.

## Packaging layout

With `output: "standalone"` in `next.config.ts`, `pnpm build` writes the
production server to `.next/standalone/server.js`. Next.js traces the
dependencies the server needs in `node_modules`. Then `scripts/postbuild-standalone.mjs` copies
`.next/static`, `public/`, `CHANGELOG.md`, `acp.config.json`, the `sql.js-fts5`
WebAssembly fallback, and the WebSocket bridge (dereferencing `ws` symlinks),
and bundles `electron-updater` into `.next/standalone/electron-updater.cjs`.

Electron runs the standalone server in production and `next dev` in
development. The installer includes only `.next/standalone`, `electron/`, and
`package.json`. The installer leaves out the rest of the repository's
`node_modules` directory.

Linux packages install desktop icons from `build/icons` (`16x16.png` through
`512x512.png`). GNOME and Yaru index hicolor through `512x512`, which is the
range those packages install.

On macOS, `build/entitlements.mac.plist` sets the Hardened Runtime permissions
for JIT compilation and library validation that Electron and its ACP agents
need.

Mellon disables `asar` because Next.js writes caches beside `.next` at runtime.
Those writes would fail inside a read-only archive.

## How commits determine the version

The release analyzer reads [Conventional Commits](https://www.conventionalcommits.org/).
It uses the subject line to select the version bump and also recognizes a
breaking change in the footer.

| Commit | Release | Example |
| --- | --- | --- |
| `feat: ...` | minor (`0.1.0` → `0.2.0`) | `feat: add per-track token budgets` |
| `fix: ...` | patch (`0.2.0` → `0.2.1`) | `fix: keep ACP session alive on retry` |
| `perf: ...` | patch | `perf: cache binary probes for 60s` |
| `feat!: ...` or `BREAKING CHANGE:` footer | major | `feat!: drop legacy provider config` |
| `chore:`, `docs:`, `style:`, `test:`, `refactor:`, `ci:` | **no release** | `chore: bump deps` |

The analyzer ignores commits it can't parse. If a typo causes it to skip
a release, amend the commit and push again.

Optional scopes appear in the changelog. For example, `feat(acp): ...`
becomes `**acp:** ...` in the release notes.

## What a release produces

- Git tag `vX.Y.Z` on the commit that triggered it.
- `CHANGELOG.md` entry under that version, grouped by type.
- GitHub Release `vX.Y.Z` with:
  - `Mellon-X.Y.Z-x86_64.AppImage` (portable Linux build)
  - `Mellon-X.Y.Z-amd64.deb` (Debian/Ubuntu package)
  - `Mellon-X.Y.Z-<arch>.dmg` / `-mac.zip` (macOS)
  - `Mellon-Setup-X.Y.Z-<arch>.exe` (Windows NSIS installer)
  - `latest-linux.yml`, `latest-mac.yml`, `latest.yml` (electron-updater feeds)
  - `SHA256SUMS.txt` (SHA-256 checksums for every attached file, starting after v0.4.0)
- GitHub build provenance attestations for every file listed in `SHA256SUMS.txt` (generated via `actions/attest@v4`).
- If release files changed, a follow-up commit `chore(release): X.Y.Z [skip ci]` that writes the changelog
  and version back to `main`. `[skip ci]` stops it from re-triggering the workflow.
- If `MELLON_SITE_DISPATCH_TOKEN` is configured in repository secrets, the workflow dispatches `mellon-release-published` to `sarvkk/mellon-site` so `mellonlab.space` syncs downloads immediately instead of waiting for the 6-hour cron.

## Verifying downloads

For releases published after v0.4.0, download the installer and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/sarvkk/mellon/releases):

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
gh attestation verify Mellon-<version>-<arch>.<ext> --repo sarvkk/mellon
```

On macOS, `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` works without installing coreutils.

**Settings → Updates** shows the two most recent versioned entries from the
bundled `CHANGELOG.md` through `GET /api/release` (skipping unversioned
headings like `Unreleased`). The panel displays up to four items per section.
**Settings → Tools & Info → About Mellon** shows the installed version and
update controls.

Shortly after launch, packaged builds use `electron-updater` to check the
GitHub release feed. Settings offers **Check for update** and **Restart to
update**. Development builds don't support automatic updates.

## Preparing a release

1. Check the commits since the latest tag and run `pnpm release:dry` to confirm
   the next version.
2. For a curated release, update `package.json` and add a matching linked
   version heading to `CHANGELOG.md` before building. Use the same heading
   format as the previous release. The app bundles this file at build time.
3. Commit the changes, push to `main`, and wait for CI. Run **release** in
   GitHub Actions. Let semantic-release create the tag.
4. Check the installers, update feeds, and release notes on GitHub. Users
   upgrading from 0.1.0 need to install 0.2.0 manually.

`scripts/release-notes.mjs` uses the matching changelog entry for GitHub
and skips inserting a duplicate. Without a matching entry, semantic-release
generates notes from commits after packaging. Those generated notes won't
appear in the already built installers.

## Local workflow

```bash
pnpm typecheck                 # same gate CI runs
pnpm package                   # next build + electron-builder → release/
pnpm package:mac               # macOS build (free ad-hoc unless CSC_LINK is set)
pnpm smoke:mac                 # verify codesign + read-only launch of Mellon.app
pnpm package:dir               # unpacked build in release/linux-unpacked (fast)
pnpm release:dry               # semantic-release --dry-run: prints the version it would cut
```

On macOS, when installing a free ad-hoc signed `.dmg` (built without a paid
Apple Developer ID), remove the download quarantine attribute once after
copying `Mellon.app` to `/Applications`:

```bash
xattr -cr /Applications/Mellon.app
```

You can also run the **ci** workflow (`workflow_dispatch` or any PR) on GitHub
Actions to build and smoke-test `Mellon.app` on `macos-latest` for free and
download the `mellon-mac-preview` `.dmg` artifact.

`pnpm release:dry` needs `GH_TOKEN` in the environment and a clean checkout on
`main`. It makes no changes and publishes nothing.

Run the packaged Linux AppImage locally.

```bash
./release/Mellon-*-x86_64.AppImage --no-sandbox
```

On distributions that restrict unprivileged user namespaces, such as Ubuntu
24.04+ with AppArmor, Electron's sandbox fails to initialize. The AppImage
exits with a `chrome-sandbox` error. The `--no-sandbox` flag works around the
error by disabling the sandbox. The `.deb` installs a `chrome-sandbox` helper
so you can run without that flag.

## Switching cadence

To release every commit, including chores, add a catch-all rule to the
analyzer in `release.config.mjs` (or use the `bump` input on the manual
**release** workflow to force a `patch` or `minor` bump).

```js
["@semantic-release/commit-analyzer", {
  preset: "conventionalcommits",
  releaseRules: [
    { breaking: true, release: "major" },
    { type: "feat", release: "minor" },
    { type: "*", release: "patch" },
  ],
}]
```

With this rule, every push qualifies for at least a patch release. Running
the workflow on each push gives every revision of `main` a matching release
and adds frequent `0.x.y` tags to the releases page.

To release only on manual tags, replace semantic-release with a job that
builds and publishes the pushed tag. The current workflow creates its own
tags. Don't configure those tags to trigger it again.

## Rolling back a bad release

```bash
gh release delete v0.2.1 --yes --cleanup-tag   # drop the release and its tag
git revert <release-commit>                     # restore the previous version
```

Publish the correction in a `fix:` commit. Never move a published tag.
People who downloaded the original build would have a different artifact
under the same version, and the changelog would no longer match it.

## Known gaps

- Free ad-hoc macOS builds work without an Apple Developer account, but
  macOS Gatekeeper requires `xattr -cr /Applications/Mellon.app` on first
  install and `electron-updater` auto-updates require a Developer ID signature.
- The Windows job still requires signing certificates (`WIN_CERTS_PFX`).
- There is no commitlint hook. A malformed subject can silently skip a release.
- React Compiler is experimental. Run `pnpm perf` after dependency or
  component changes to catch regressions.
