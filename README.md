<p align="center">
  <img src="public/brand/banner.png" alt="Mellon — The Active Learning Workbench" width="640" />
</p>

[![GitHub Release](https://img.shields.io/github/v/release/sarvkk/mellon)](https://github.com/sarvkk/mellon/releases)

# Mellon

Mellon is an active learning workbench for understanding technical concepts, papers, and codebases. It turns your local models, API keys, or coding agents into structured tutors that ask for your reasoning before giving full answers.

> Friction during learning is not what makes studying hard. It is what helps you understand a topic well enough to apply it elsewhere.

## Quick Start

Requires **Node.js 20+**, **pnpm**, and either a local model server (Ollama, llama.cpp, LM Studio), an API key, or a supported ACP CLI.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

To run as a desktop window with Electron:

```bash
pnpm app:dev   # Dev server + Electron
pnpm app       # Production build + Electron
pnpm package   # Build installers into release/ (Linux AppImage/deb, macOS dmg/zip, Windows NSIS)
```

Packaged builds auto-update via `electron-updater` and expose **Check for
update** / **Restart to update** in Settings.

## Remote Access & MCP Gateway

Mellon's API stays loopback-only by default. To reach it from another device,
set `MELLON_SESSION_TOKEN` on the server, open `https://<host>/?token=<token>`
once to receive the httpOnly session cookie, and use `Authorization: Bearer`
or `x-mellon-token` for non-browser clients. Provider API keys stay server-side
in the OS keychain or encrypted `~/.mellon/secrets.enc`.

External MCP clients can call `POST /api/mcp` (JSON-RPC 2.0 over HTTP) to list
and invoke Mellon's built-in tools. See
[Runtimes & Providers](docs/runtimes.md#mcp-passthrough-gateway).

## Study Skills

<p align="center">
  <img src="public/brand/skill-socratic.png" alt="/socratic — Socratic Tutor" width="160" />
  <img src="public/brand/skill-feynman.png" alt="/feynman — Feynman Teach-Back" width="160" />
  <img src="public/brand/skill-recall.png" alt="/recall — Active Recall Drill" width="160" />
  <img src="public/brand/skill-principles.png" alt="/principles — First-Principles Study" width="160" />
</p>

Four study skills live in `.agents/skills/` and load automatically for ACP agents running in this workspace:

| Skill | What it does | Mode |
| --- | --- | --- |
| [**Socratic Tutor**](.agents/skills/socratic-tutor/SKILL.md) | Probes your mental model one question at a time with a 4-level hint ladder and a transfer check. | `/explain`, `/code` |
| [**Feynman Teach-Back**](.agents/skills/feynman-teachback/SKILL.md) | Tests plain-language explanations for jargon, causal gaps, and edge cases. | `/feynman` |
| [**Active Recall Drill**](.agents/skills/active-recall-drill/SKILL.md) | Runs 4-tier drills from prediction to far transfer, with confidence checks. | `/quiz` |
| [**First-Principles Study**](.agents/skills/first-principles-study/SKILL.md) | Builds a dependency-ordered roadmap with an active gate at each milestone. | `/plan` |

## Documentation

- [Runtimes & Providers](docs/runtimes.md) — ACP CLIs, local/API HTTP providers, built-in tools, and `.env.local` setup
- [Features](docs/features.md) — Walkthrough, learner profile, study modes, knowledge graph, projects, and desktop app
- [Keyboard Shortcuts](docs/shortcuts.md) — Default bindings and custom shortcut rebinding
- [Architecture & UI Stack](docs/architecture.md) — Directory layout and component libraries
- [Releases & Update Logs](docs/releases.md) — Commit convention, automated releases, Electron packaging, and the in-app changelog
- [ADR 0001: Vite+ SPA evaluation](docs/adr/0001-vite-plus-spa-evaluation.md) — Why the Electron client stays on Next.js standalone
- [AGENTS.md](AGENTS.md) — Workspace rules for coding and learning agents

## Development Checks

```bash
pnpm test        # unit tests
pnpm typecheck
pnpm lint
pnpm check       # typecheck + lint + knip + unit tests
pnpm build
pnpm test:e2e    # Playwright E2E against the built standalone server + replay agent
pnpm perf        # startup, response, turn latency, and RSS metrics
```

## License

MIT — see [LICENSE](LICENSE).
