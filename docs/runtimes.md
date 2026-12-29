# Runtimes & Providers

Mellon connects to local coding agents over ACP (stdio JSON-RPC) and to local
or hosted HTTP model APIs. It understands ACP v1 session updates plus ACP v2
subagent and background-shell lifecycle events.

## ACP Runtimes

Mellon reuses each track's ACP session across turns. The persistent pool
(`src/lib/acp/acp-runtime.ts`) multiplexes runtimes by `[agentId, lane, cwd]`,
so tracks sharing the same agent, lane, and directory share one warm process
via per-track `sessionId` mappings. Cap total pooled processes with
`MELLON_ACP_POOL_MAX` (default `6`). The picker uses live options from a
matching agent and project when available. Otherwise, it requests
`/api/acp/models` for that directory. The first prompt can reuse the session
that supplied the model, mode, and reasoning effort options.

On Windows, you can specify a command such as `codex-acp.exe` or a quoted
directory on `PATH`. For commands without an extension, Mellon checks
extensions in `PATHEXT` order.

| Runtime | Command | Install | Auth | Env override |
| --- | --- | --- | --- | --- |
| **Antigravity** | `agy acp` | Install Antigravity CLI (`agy` on `PATH`) | `agy acp --login` | `AGY_BIN` |
| **Claude Code** | `claude-agent-acp` | `npm i -g @zed-industries/claude-agent-acp` | `claude login` | `CLAUDE_ACP_BIN` |
| **OpenAI Codex** | `codex-acp` | `npm install --global @agentclientprotocol/codex-acp` | `codex login` | `CODEX_ACP_BIN` |
| **OpenCode** | `opencode acp` | `curl -fsSL https://opencode.ai/install \| bash` | `opencode auth login` | `OPENCODE_BIN` |
| **GitHub Copilot** | `copilot --acp` | `npm i -g @github/copilot` | `copilot`, then `/login` | `COPILOT_BIN` |
| **Grok Build** | `@cursor/sdk` (bundled) | Bundled with Mellon — no separate CLI | `GROK_BUILD_API_KEY`, `CURSOR_API_KEY`, or browser sign-in (`POST /api/acp/grok-login`) | `GROK_BUILD_API_KEY` |

On Linux, use `npm install --global --prefix "$HOME/.local" @agentclientprotocol/codex-acp`.
Mellon finds the adapter in `~/.local/bin`. Add that directory to your shell's
`PATH` if you also want to run `codex-acp` from a terminal.

### Study vs. Code Lanes

`runtimeLane()` (`src/lib/acp/study-lane.ts`) isolates non-code tutoring turns
into a `study` lane rooted at `~/.mellon/study-cwd` when no project,
`accept-edits` mode, or tutor notes are active and `cwd` is unset or matches
`process.cwd()`, `ACP_DEFAULT_CWD`, or the study directory. All other turns use
the `code` lane. Set `MELLON_ACP_DISABLE_STUDY_LANE=1` to disable lane
separation.

- In the `study` lane, Codex runs under an isolated `CODEX_HOME`/`HOME`
  (`~/.mellon/agent-homes/codex-study`, symlinking `auth.json`) with a
  read-only sandbox, `approval_policy = "never"`, shell/web/plugin/agent
  features disabled, and a sanitized `study-models.json` catalog whenever
  models require `code_mode_only` or `apply_patch_tool_type` (read from
  `models_cache.json` or `codex debug models --bundled`).
- In the `study` lane, Antigravity passes
  `--include-default-customizations=false --disable-telemetry`.

### Direct Codex `app-server` Runtime

`getCodexRuntime()` (`src/lib/acp/codex-module.ts`) prefers
`PersistentCodexAppServerRuntime` (`src/lib/acp/codex-app-server-runtime.ts`),
speaking directly to `codex app-server` over stdio JSON-RPC. If the binary is
missing or the startup handshake fails, it falls back once to the `codex-acp`
adapter (`PersistentAcpRuntime`); accepted turns are never replayed.

Thread IDs are stored in SQLite `app_state` (`codexThread:<lane,cwd,trackId>`)
so turns resume via `thread/resume` (falling back to `thread/start`).

### Speed Picker (`speed` / `service_tier`)

`speedConfigFor()` and `resolveSpeedForSession()` (`src/lib/acp/protocol.ts`)
expose the composer speed picker whenever a session returns more than one
option for `id: "speed"`, `id: "service_tier"`, or `category: "speed"`.
Selection resolves in order: an explicit valid saved choice, the session's
`currentValue`, `"default"`, then the first option — never defaulting to
`"fast"`. In the direct Codex runtime, unset or `"off"` values map to
`"default"`, overridable with `MELLON_CODEX_SERVICE_TIER`.

### Custom Agent Registry and Command Overrides

Mellon ships the repository's `acp.config.json` alongside the standalone
server and packaged app. Put your overrides in `~/.mellon/acp.config.json`.
To change the location of the user file, set `MELLON_ACP_CONFIG`. To use
a different base file, set `MELLON_ACP_BASE_CONFIG`.

```json
{
  "agents": {
    "opencode": {
      "command": "/opt/custom/opencode",
      "args": ["acp"],
      "env": { "MY_FLAG": "1" }
    }
  }
}
```

Mellon accepts CLI command overrides for the five CLI agents (`agy`, `claude`,
`codex`, `opencode`, and `copilot`) and ignores unknown keys. Your settings replace
only the fields you specify. Mellon merges `env` one variable at a time.

You can also edit the command and arguments in **Settings → Agents**
or use `GET` and `POST /api/acp/agents` (`{ agentId, command, args, reset: true }`).
Saving clears the binary probe cache so the next turn uses the new command.

### ACP v2 Events

`src/lib/acp/v2-events.ts` converts `subagent.*` notifications into **Subagent**
chips and `background_shell.*` or `terminal.*` notifications into **Background
shell** chips. Both use `LiveToolEvent`. Providers declare support through
`supportsSubagentEvents` or `supportsBackgroundShells`. Mellon handles
unrecognized updates as ordinary tool calls.

### Running a Windows Host against WSL

On Windows, you can run Linux agent binaries in a WSL distribution.

| Variable | Purpose |
| --- | --- |
| `MELLON_USE_WSL=1` | Use the default WSL distro |
| `MELLON_WSL_DISTRO=Ubuntu` | Target a specific distro (`wsl.exe -d <distro> -- <cmd>`) |
| `MELLON_WSL_BIN` | Override the `wsl.exe` binary path |

Mellon checks the binary with `wsl.exe -d <distro> -- <command> --version`.
It puts the WSL command prefix before the agent's configured arguments and
uses the same local stdio connection. Windows drive paths map to
`/mnt/<drive>/...` and UNC paths under `\\wsl$\...` map to `/...`.

## Local Models & HTTP API Providers

Set up providers in **Settings → Providers**. The server
stores keys in the OS keychain when a keyring is available. Otherwise, it
uses an AES-256-GCM encrypted file at `~/.mellon/secrets.enc`. To change the
directory, set `MELLON_SECRETS_DIR`. To always use the file, set
`MELLON_SECRET_BACKEND=file`.

Mellon never writes API keys to browser storage. On startup, it migrates
legacy keys out of localStorage and removes the old copies.

| Runtime | Presets | Standards | Env variables |
| --- | --- | --- | --- |
| **Local** | Ollama, llama.cpp server, LM Studio, custom local | `ollama` (`/api/chat`), `openai-compatible` (`/v1/chat/completions`), `anthropic` (`/v1/messages`) | `OLLAMA_HOST`, `LLAMA_CPP_URL` |
| **API** | OpenRouter, OpenAI API, Anthropic API, custom endpoint | `openai-compatible`, `anthropic`, `ollama` | `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MELLON_API_KEY` |

The browser can check whether a key is set through `/api/secrets`. The server
adds the key to outgoing requests and sends environment keys only to the
corresponding provider's official hosts. Local provider URLs must resolve
to loopback addresses.

### Anthropic Prompt Caching & Project Context

For official `api.anthropic.com` endpoints only,
`src/lib/llm/providers/anthropic.ts` adds `cache_control: { type: "ephemeral" }`
to the system prompt block (when non-empty) and the last non-empty history
message. Streaming usage parsing tracks `cache_read_input_tokens` and
`cache_creation_input_tokens`, includes both in the reported `inputTokens`
total (matching the inclusive `api` convention), passes `cachedReadTokens` to
`onUsage`, and records both cache counts in wire events.

`buildProjectContextPrompt()` (`src/lib/projects-server.ts`) caches up to 64
rendered project prompts keyed by resolved path, `learningMode`, and
`maxTotalChars`, invalidating on file list, `mtimeMs`, or `sizeBytes` changes.
Instructions come first, followed by skills prioritized for the active mode
(`explain` → `socratic-tutor`, `quiz` → `active-recall-drill`, `feynman` →
`feynman-teachback`, `plan` → `first-principles-study`, `crucible` →
`crucible`; UI/copywriting skills `react-ui-stack`, `design-taste-frontend`,
and `taste-copywriting` sort last outside `code` mode), then `README.md`.

### Local Usage & Quota Caching

`GET /api/acp/usage` (`src/lib/acp/usage-store.ts`) caches collected local
usage and provider quotas for 60 seconds (`USAGE_CACHE_TTL_MS`), fetching a
90-day superset that is sliced for shorter ranges. Cache entries are scoped to
the user home, `CODEX_HOME`, `MELLON_HOME`, and a hash of `OPENROUTER_API_KEY`,
with in-flight request deduplication and truncation guards (OpenCode 2,000
rows, Copilot 4,000 newest events).

- OpenCode and Copilot SQLite reads use `node:sqlite` (`DatabaseSync`
  read-only) when available, falling back to `sqlite3` or `python3`, with
  OpenCode table probing (`session_v2` / `session`) cached by file stats.
- Codex and Claude JSONL logs are scanned asynchronously with a 200-entry LRU
  summary cache keyed by `mtimeMs` and `size`.
- Clicking **Refresh** in the Usage dialog sends `?refresh=1`, bypassing and
  clearing the usage cache, in-flight request, and OpenCode table cache.

### Built-in Tools for HTTP Providers

OpenAI-compatible HTTP providers can call server-side tools
(`src/lib/llm/tools.ts`) for up to four rounds. If a local model rejects
`tools`, Mellon can continue without them. The session mode determines which
tools are available.

- **Read-only tools:** `read`, `ls`, `find`, `grep`, `web_fetch`, `web_search`,
  `save_note`, and `list_notes`. Project file reads remain inside the
  registered project. `web_fetch` accepts public HTTP or HTTPS destinations,
  checks resolved addresses and redirects, and caps its response size.
- **Write and shell tools:** `write`, `edit`, and `bash` are available in
  `default` and `accept-edits` modes. File tools remain inside the registered
  project. Shell commands run in the active project directory and have a
  30-second timeout with capped output.

### MCP Passthrough Gateway

External MCP clients can use the same tools over HTTP through `POST /api/mcp`.
The endpoint supports JSON-RPC 2.0 methods `initialize`, `ping`, `tools/list`,
and `tools/call`. Notifications return HTTP 202.

You can also set `MELLON_ACP_MCP_URL` to advertise an MCP server to new ACP
sessions. Agents must advertise HTTP MCP support during initialization. Use
HTTPS or loopback HTTP and set `MELLON_ACP_MCP_BEARER_TOKEN` if the endpoint
requires a bearer token.

```bash
curl -s http://127.0.0.1:3000/api/mcp \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $MELLON_SESSION_TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Use `?cwd=<registered project path>` to select a project. Mellon checks the path
against `~/.mellon/projects.json`. If you omit `cwd`, Mellon uses
`ACP_DEFAULT_CWD` or the server's working directory. In production, that's
the standalone server directory.

Set `?sessionMode=plan|default|accept-edits` to choose a mode. In the default
`plan` mode, clients can neither list nor run write, edit, or bash tools.

The same `/api/*` middleware checks for a loopback `Host`, same-origin
`Origin` and `Sec-Fetch-Site` headers, and a session token when configured
(`Authorization: Bearer`, `x-mellon-token`, or cookie).

## Binary Discovery & `.env.local`

For optional overrides, copy `.env.example` to `.env.local`.

```bash
cp .env.example .env.local
```

Mellon looks for binaries in this order in `src/lib/acp/binaries.ts`.

1. Environment overrides (`AGY_BIN`, `CLAUDE_ACP_BIN`, `CODEX_ACP_BIN`, `OPENCODE_BIN`, `COPILOT_BIN`)
2. User ACP registry overrides (`~/.mellon/acp.config.json` / `MELLON_ACP_CONFIG`)
3. Managed tool directories (`~/.t3/tools/*`, `~/.local/bin/*`, `~/.opencode/bin/opencode`)
4. System `PATH` (skipping non-ACP shims such as `/usr/bin/copilot`)
5. WSL target command when `MELLON_USE_WSL=1` or `MELLON_WSL_DISTRO` is set on Windows

Do not commit API keys. Store keys in **Settings → Providers**.
Host environment keys take precedence only for their official provider hosts.
