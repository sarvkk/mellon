# Runtimes & Providers

Mellon connects to local coding agents over ACP (stdio JSON-RPC) and to local
or hosted HTTP model APIs. It understands ACP v1 session updates plus ACP v2
subagent and background-shell lifecycle events.

## ACP Runtimes

Mellon reuses each track's ACP session across turns. The picker uses live
options from a matching agent and project when available. Otherwise, it
requests `/api/acp/models` for that directory. The first prompt can reuse
the session that supplied the model, mode, and reasoning effort options.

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
