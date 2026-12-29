const bump = (process.env.MELLON_RELEASE_BUMP || "auto").trim().toLowerCase();

const releaseRules =
  bump === "patch"
    ? [
        { breaking: true, release: "patch" },
        { type: "feat", release: "patch" },
        { type: "fix", release: "patch" },
        { type: "perf", release: "patch" },
        { type: "revert", release: "patch" },
      ]
    : bump === "minor"
      ? [
          { breaking: true, release: "minor" },
          { type: "feat", release: "minor" },
          { type: "fix", release: "minor" },
          { type: "perf", release: "minor" },
          { type: "revert", release: "minor" },
        ]
      : [{ breaking: true, release: "minor" }];

export default {
  branches: ["main"],
  tagFormat: "v${version}",
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "conventionalcommits",
        releaseRules,
      },
    ],
    [
      "./scripts/release-notes.mjs",
      {
        preset: "conventionalcommits",
      },
    ],
    [
      "@semantic-release/npm",
      {
        npmPublish: false,
      },
    ],
    [
      "@semantic-release/exec",
      {
        prepareCmd: "node scripts/release-prepare.mjs ${nextRelease.version}",
      },
    ],
    [
      "@semantic-release/github",
      {
        assets: [
          { path: "release/*.AppImage", label: "Mellon AppImage (Linux x64)" },
          { path: "release/*.deb", label: "Mellon .deb (Linux x64)" },
          { path: "release/latest-linux.yml", label: "Linux update metadata" },
          { path: "release/*.dmg", label: "Mellon DMG (macOS)" },
          { path: "release/*-mac.zip", label: "Mellon .zip (macOS)" },
          { path: "release/latest-mac.yml", label: "macOS update metadata" },
          { path: "release/*.exe", label: "Mellon installer (Windows)" },
          { path: "release/latest.yml", label: "Windows update metadata" },
          { path: "release/SHA256SUMS.txt", label: "SHA-256 checksums" },
          { path: "release/*.blockmap" },
        ],
      },
    ],
    [
      "@semantic-release/git",
      {
        assets: ["CHANGELOG.md", "package.json"],
        message: "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
      },
    ],
  ],
};
