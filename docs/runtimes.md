# Runtimes & Providers

Mellon connects to local coding agents over ACP v1 (stdio JSON-RPC) and to local or hosted HTTP model APIs.

## ACP Runtimes

Mellon keeps warm per-track ACP sessions across turns and probes `configOptions` via `/api/acp/models` to populate the model, mode, and reasoning effort pickers.

| Runtime | Command | Install | Auth | Env override |
| --- | --- | --- | --- | --- |
| **Antigravity** | `agy acp` | Install Antigravity CLI (`agy` on `PATH`) | `agy acp --login` | `AGY_BIN` |
| **Claude Code** | `claude-agent-acp` | `npm i -g @zed-industries/claude-agent-acp` | `claude login` | `CLAUDE_ACP_BIN` |
| **OpenAI Codex** | `codex-acp` | `npm i -g @zed-industries/codex-acp` | `codex login` | `CODEX_ACP_BIN` |
| **OpenCode** | `opencode acp` | `curl -fsSL https://opencode.ai/install \| bash` | `opencode auth login` | `OPENCODE_BIN` |
| **GitHub Copilot** | `copilot --acp` | `npm i -g @github/copilot` | `copilot`, then `/login` | `COPILOT_BIN` |

## Local Models & HTTP API Providers

Configure these in **Settings → Local & APIs**. Keys stay in local browser storage or host environment variables.

| Runtime | Presets | Standards | Env variables |
| --- | --- | --- | --- |
| **Local** | Ollama, llama.cpp server, LM Studio, custom local | `ollama` (`/api/chat`), `openai-compatible` (`/v1/chat/completions`), `anthropic` (`/v1/messages`) | `OLLAMA_HOST`, `LLAMA_CPP_URL` |
| **API** | OpenRouter, OpenAI API, Anthropic API, custom endpoint | `openai-compatible`, `anthropic`, `ollama` | `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MELLON_API_KEY` |

### Built-in Tools for HTTP Providers

OpenAI-compatible HTTP providers support a server-side toolset (`src/lib/llm/tools.ts`) with up to 4 tool rounds, automatic fallback when a local model rejects `tools`, and mode-based access:

- **Read-only (`plan` mode + all modes):** `read` (optional `offset`/`limit` lines), `ls`, `find`, `grep`, `web_fetch` (public HTTP/HTTPS pages, 10s timeout, 12K cap), `web_search` (no API key needed), `save_note` (writes Markdown to `<project>/.mellon/notes/` or `~/.mellon/notes/`), and `list_notes`.
- **Write & shell (`default` / `accept-edits` only):** `write`, `edit` (exact search-and-replace), and `bash` (30s timeout, output capped, runs in the active project directory). File tools enforce project-root path traversal guards.

## Binary Discovery & `.env.local`

Copy `.env.example` to `.env.local` for optional overrides:

```bash
cp .env.example .env.local
```

`src/lib/acp/binaries.ts` checks:

1. Environment overrides (`AGY_BIN`, `CLAUDE_ACP_BIN`, `CODEX_ACP_BIN`, `OPENCODE_BIN`, `COPILOT_BIN`)
2. Managed tool directories (`~/.t3/tools/*`, `~/.local/bin/*`, `~/.opencode/bin/opencode`)
3. System `PATH` (skipping non-ACP shims such as `/usr/bin/copilot`)

Do not commit API keys.
