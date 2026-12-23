# Runtimes & Providers

Mellon connects to local coding agents over ACP (stdio JSON-RPC) and to local
or hosted HTTP model APIs. It understands ACP v1 session updates plus ACP v2
subagent and background-shell lifecycle events.

## ACP Runtimes

Mellon keeps warm per-track ACP sessions across turns and probes `configOptions` via `/api/acp/models` to populate the model, mode, and reasoning effort pickers.

| Runtime | Command | Install | Auth | Env override |
| --- | --- | --- | --- | --- |
| **Antigravity** | `agy acp` | Install Antigravity CLI (`agy` on `PATH`) | `agy acp --login` | `AGY_BIN` |
| **Claude Code** | `claude-agent-acp` | `npm i -g @zed-industries/claude-agent-acp` | `claude login` | `CLAUDE_ACP_BIN` |
| **OpenAI Codex** | `codex-acp` | `npm i -g @zed-industries/codex-acp` | `codex login` | `CODEX_ACP_BIN` |
| **OpenCode** | `opencode acp` | `curl -fsSL https://opencode.ai/install \| bash` | `opencode auth login` | `OPENCODE_BIN` |
| **GitHub Copilot** | `copilot --acp` | `npm i -g @github/copilot` | `copilot`, then `/login` | `COPILOT_BIN` |

### Custom Agent Registry and Command Overrides

Runtime definitions live in `acp.config.json` at the repository root (shipped
beside the standalone server and packaged app). User overrides are stored in
`~/.mellon/acp.config.json` (override the path with `MELLON_ACP_CONFIG`, or the
base file with `MELLON_ACP_BASE_CONFIG`).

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

- Only CLI agent IDs (`agy`, `claude`, `codex`, `opencode`, `copilot`) can be
  overridden. Unknown keys are ignored.
- Overrides are partial-merged over the base config (user fields win, `env`
  maps merge key-by-key).
- Edit command and args inline under **Settings → Models & Agents** or via
  `GET`/`POST /api/acp/agents` (`{ agentId, command, args, reset: true }`). Saving
  clears the binary probe cache so the next turn uses the new command.

### ACP v2 Events

`src/lib/acp/v2-events.ts` normalizes `subagent.*` and `background_shell.*` /
`terminal.*` notifications into `LiveToolEvent` chips labeled **Subagent** and
**Background shell**. Providers that declare `supportsSubagentEvents` or
`supportsBackgroundShells` advertise these capabilities; unknown update shapes
fall through to regular tool-call handling.

### Running a Windows Host against WSL

On Windows, Mellon can launch the Linux agent binaries inside a WSL distribution
instead of spawning native Windows processes:

| Variable | Purpose |
| --- | --- |
| `MELLON_USE_WSL=1` | Use the default WSL distro |
| `MELLON_WSL_DISTRO=Ubuntu` | Target a specific distro (`wsl.exe -d <distro> -- <cmd>`) |
| `MELLON_WSL_BIN` | Override the `wsl.exe` binary path |

Binary probes run `wsl.exe -d <distro> -- <command> --version`; resolved command
prefix arguments are prepended before the agent's configured args. Windows
paths are converted to `/mnt/<drive>/...` (or UNC `\\wsl$\...` → `/...`), and
the spawn still runs through the local stdio transport.

## Local Models & HTTP API Providers

Configure these in **Settings → Models & Agents → Local & APIs**. Provider API
keys are stored server-side in the OS keychain when a keyring is available, or
in an AES-256-GCM encrypted file at `~/.mellon/secrets.enc` (override the
directory with `MELLON_SECRETS_DIR`; force the file backend with
`MELLON_SECRET_BACKEND=file`). Keys are never written to browser storage;
legacy keys in old localStorage payloads are migrated on startup and stripped.

| Runtime | Presets | Standards | Env variables |
| --- | --- | --- | --- |
| **Local** | Ollama, llama.cpp server, LM Studio, custom local | `ollama` (`/api/chat`), `openai-compatible` (`/v1/chat/completions`), `anthropic` (`/v1/messages`) | `OLLAMA_HOST`, `LLAMA_CPP_URL` |
| **API** | OpenRouter, OpenAI API, Anthropic API, custom endpoint | `openai-compatible`, `anthropic`, `ollama` | `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MELLON_API_KEY` |

Provider secrets are exposed to the browser only through masked
`/api/secrets` status checks; the server hydrates keys into provider requests.
Environment API keys are attached only to their official provider hosts, and
local provider URLs must resolve to loopback addresses.

### Built-in Tools for HTTP Providers

OpenAI-compatible HTTP providers support a server-side toolset
(`src/lib/llm/tools.ts`) with up to four tool rounds, fallback when a local
model rejects `tools`, and mode-based access:

- **Read-only tools:** `read`, `ls`, `find`, `grep`, `web_fetch`, `web_search`,
  `save_note`, and `list_notes`. Project file reads remain inside the
  registered project. `web_fetch` accepts public HTTP or HTTPS destinations,
  checks resolved addresses and redirects, and caps its response size.
- **Write and shell tools:** `write`, `edit`, and `bash` are available in
  `default` and `accept-edits` modes. File tools remain inside the registered
  project. Shell commands run in the active project directory and have a
  30-second timeout with capped output.

### MCP Passthrough Gateway

`POST /api/mcp` exposes the same toolset as an MCP JSON-RPC 2.0 endpoint over
HTTP so external MCP clients can call Mellon's read-only tools (`initialize`,
`ping`, `tools/list`, `tools/call`; notifications return HTTP 202).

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

- Optional query parameters: `?cwd=<registered project path>` (validated
  against `~/.mellon/projects.json`) and `?sessionMode=plan|default|accept-edits`.
  When `cwd` is omitted it defaults to `ACP_DEFAULT_CWD` or the server working
  directory (the standalone server directory in production). `plan` is the
  default, so write/edit/bash are not listed or runnable unless the caller
  explicitly asks for another mode.
- Protected by the same `/api/*` middleware as every other route: loopback
  `Host`, same-origin `Origin`/`Sec-Fetch-Site`, and the session token when
  configured (`Authorization: Bearer`, `x-mellon-token`, or cookie).

## Binary Discovery & `.env.local`

Copy `.env.example` to `.env.local` for optional overrides:

```bash
cp .env.example .env.local
```

`src/lib/acp/binaries.ts` checks:

1. Environment overrides (`AGY_BIN`, `CLAUDE_ACP_BIN`, `CODEX_ACP_BIN`, `OPENCODE_BIN`, `COPILOT_BIN`)
2. User ACP registry overrides (`~/.mellon/acp.config.json` / `MELLON_ACP_CONFIG`)
3. Managed tool directories (`~/.t3/tools/*`, `~/.local/bin/*`, `~/.opencode/bin/opencode`)
4. System `PATH` (skipping non-ACP shims such as `/usr/bin/copilot`)
5. WSL target command when `MELLON_USE_WSL=1` or `MELLON_WSL_DISTRO` is set on Windows

Do not commit API keys. Host environment keys take precedence only for their
official provider hosts; prefer **Settings → Models & Agents** for stored keys.
