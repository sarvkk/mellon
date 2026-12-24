const { execFileSync } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");

const MAC_STANDARD_PATH_DIRS = [
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/local/bin",
  "/usr/local/sbin",
  "~/.local/bin",
  "~/.opencode/bin",
  "~/.grok/bin",
  "~/.bun/bin",
  "~/.cargo/bin",
];

function expandHomeDir(entry, homeDir = os.homedir()) {
  if (entry.startsWith("~/")) return path.join(homeDir, entry.slice(2));
  return entry;
}

/**
 * Merges PATH lists while preserving order and removing empty/duplicate entries.
 */
function mergePathEntries(lists, delimiter = path.delimiter) {
  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    if (!list) continue;
    const parts = Array.isArray(list) ? list : String(list).split(delimiter);
    for (const raw of parts) {
      const entry = raw.trim();
      if (!entry || seen.has(entry)) continue;
      seen.add(entry);
      merged.push(entry);
    }
  }
  return merged.join(delimiter);
}

/**
 * Extracts PATH captured between sentinel markers from a login shell's output.
 * Ignores shell startup banners or MOTD lines printed before/after the markers.
 */
function parseShellPathOutput(stdout) {
  const match = String(stdout || "").match(/__MELLON_PATH_START__([\s\S]*?)__MELLON_PATH_END__/);
  if (!match) return "";
  return match[1].replace(/[\r\n]+/g, "").trim();
}

function readMacLoginShellPath(shellPath, env) {
  const shell = shellPath || "/bin/zsh";
  try {
    const stdout = execFileSync(
      shell,
      ["-ilc", 'printf "__MELLON_PATH_START__%s__MELLON_PATH_END__" "$PATH"'],
      {
        encoding: "utf8",
        timeout: 2500,
        stdio: ["ignore", "pipe", "ignore"],
        env: {
          ...env,
          // Keep interactive shell startup quiet and non-blocking.
          DISABLE_AUTO_UPDATE: "true",
          ZSH_TMUX_AUTOSTART: "false",
        },
      },
    );
    return parseShellPathOutput(stdout);
  } catch {
    return "";
  }
}

/**
 * On macOS, apps launched from Finder/Spotlight/Dock inherit only a minimal
 * PATH (`/usr/bin:/bin:/usr/sbin:/sbin`). Hydrate `env.PATH` from the user's
 * login shell plus common Homebrew/user tool directories so ACP binaries work.
 */
function hydrateMacProcessPath(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  if (platform !== "darwin") return env.PATH || "";

  const homeDir = options.homeDir ?? os.homedir();
  const readLoginPath = options.readLoginPath ?? (() => readMacLoginShellPath(env.SHELL, env));
  const loginPath = readLoginPath();
  const standardDirs = MAC_STANDARD_PATH_DIRS.map((dir) => expandHomeDir(dir, homeDir));

  // Prefer the user's login shell PATH first, then existing env.PATH, then standard macOS fallbacks.
  const hydrated = mergePathEntries([loginPath, env.PATH || "", standardDirs], ":");
  env.PATH = hydrated;
  return hydrated;
}

module.exports = {
  MAC_STANDARD_PATH_DIRS,
  mergePathEntries,
  parseShellPathOutput,
  hydrateMacProcessPath,
};
