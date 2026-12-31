<p align="center">
  <img src="public/brand/banner.png" alt="Mellon — Keep the hard part. An open-source tutor for code, papers, and technical concepts." width="720" />
</p>

<p align="center">
  <a href="https://mellonlab.space/"><img src="https://img.shields.io/badge/website-mellonlab.space-537008.svg" alt="Website" /></a>
  <a href="https://github.com/sarvkk/mellon/releases"><img src="https://img.shields.io/github/v/release/sarvkk/mellon" alt="GitHub Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg" alt="Node 20+" />
  <img src="https://img.shields.io/badge/ACP-v1%20%2B%20v2-6e56cf.svg" alt="ACP v1 + v2" />
</p>

# Mellon

Mellon is a local-first active learning workbench for understanding technical concepts, research papers, and real codebases. Connect your coding agents (over ACP), local models, or API keys, and Mellon turns them into structured tutors that probe your mental model before giving away full answers.

Visit [mellonlab.space](https://mellonlab.space/) for the project website.

> Friction during learning is not what makes studying hard. It is what helps you understand a topic well enough to apply it elsewhere.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/workspace-dark.png" />
    <img src="docs/images/workspace-light.png" width="840" alt="A learner proposes clearing slot 4 to empty in a linear-probing hash table; Codex shows why lookup for plum breaks or degrades to O(n), asks for the third slot state, and schedules Tombstones for review." />
  </picture>
</p>

## Key Capabilities

- **Six structured study modes:** Socratic tutoring (`/explain`), dependency-ordered roadmaps (`/plan`), plain-language teach-back (`/feynman`), 4-tier active recall drills (`/quiz`), runnable code study (`/code`), and day-zero adversarial reinvention (`/crucible`).
- **Bring your own agent or model:** Persistent stdio **ACP** sessions for Antigravity, Claude Code, OpenAI Codex, OpenCode, and GitHub Copilot — plus local servers (Ollama, llama.cpp, LM Studio) and hosted APIs (OpenRouter, OpenAI, Anthropic).
- **Local-first SQLite workspace & FTS5 search:** Tracks, drafts, turn events, knowledge graph, pre-baked recall prompts, custom study packs, and quick captures persist in `~/.mellon/mellon.db` (schema v4) with lazy per-track turn hydration, `POST /api/search` full-text search (`Cmd/Ctrl+K`), reconnectable streaming turns, continuation cards, editable agent handoffs, sidebar **All / Unfinished / Recent** filters, workspace export/restore, save-failure recovery (**Copy** / **Download** / **Retry**), and hidden git checkpoints.
- **Knowledge Graph, FSRS v5, & FIRe triage:** Automatically extracts concepts and recall prompts from tutoring turns into an interactive 2D/3D graph (`introduced`, `practiced`, `mastered`, `gap`), schedules reviews with FSRS v5, propagates Fractional Implicit Repetition (FIRe) down `prerequisite` edges, runs a unified project-scoped review queue with resumable Micro-Drill batches and evidence-led concept details, and surfaces delayed transfer (`>= 7` days) and recurring gaps in an optional **Weekly review**.
- **Portable Study Packs & Crucible Scar-Tissue Cards:** Ships 10 built-in packs (2 beginner starter packs and 8 Crucible packs, blind and zero-black-box), separates studying from pack authoring (**Manage packs**), supports `.mellon-pack.json` import/export, and generates downloadable SVG/PNG Scar-Tissue lineage cards (`v0 → kill trace → vK → canon`).
- **Split-Pane Mnemonic Reader & AI History Audit:** Study local project files (with server-side search and pagination), uploaded local PDFs (up to 25 MB, bundled `unpdf`), arXiv HTML papers (with TeX math and inline raster figures), web articles, or pasted notes in a resizable split pane with section-anchored `/quiz`, `/feynman`, and `/crucible` checkpoints (plus optional **Closed-book Reader** concealment), or audit exported ChatGPT/Claude `conversations.json` locally to surface recurring blind spots.
- **Sandboxed Interactive Labs, Menu-Bar Micro-Drills, & Experimental Labs:** Renders locked-down zero-network `mellon-sim` micro-simulations, inline `// TODO(human)` fill-in blocks, and executable `mellon-lab` Crucible referees (JS/TS inside a zero-network iframe sandbox, plus Python 3 via `POST /api/labs/run` with per-project virtualenv selection) featuring progressive hint gating (`noHints` delays hints to 3 failed attempts by default) and last-two-run comparison, an Electron system-tray 60s Micro-Drill & clipboard Quick Capture popover (`Cmd/Ctrl+Shift+M` and `Cmd/Ctrl+Shift+C`), and opt-in **Settings → Labs** modes (**Economy mode**, **Blind recall**, and **Closed-book Reader**).
- **Rich study surface:** GitHub-Flavored Markdown, LaTeX math (including math code blocks), syntax-highlighted code blocks, inline local images with a built-in **Image Annotator**, live Codex quota status, eight light/dark appearance presets (default **Mellon** light) plus custom theme editing, and custom system or uploaded reading fonts.
- **Desktop app & security boundaries:** Builds an Electron desktop app (Linux AppImage/deb, macOS dmg/zip, Windows NSIS) with auto-updates, OS keychain / AES-256-GCM secret storage, loopback/origin API guards, and an optional HTTP MCP gateway.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/knowledge-graph-dark.png" />
    <img src="docs/images/knowledge-graph-light.png" width="840" alt="The knowledge graph connects nine hash-table concepts with Tombstones selected as a due gap, showing the recorded misconception evidence, FSRS recall stats, and next exercise." />
  </picture>
</p>

## Split-Pane Mnemonic Reader

Open **Reader** to study papers, local code files, or pasted notes side-by-side with section-anchored `/quiz`, `/feynman`, and `/crucible` checkpoints.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/reader-dark.png" />
    <img src="docs/images/reader-light.png" width="840" alt="The split-pane Mnemonic Reader displays Raft §5.4 sections beside a /feynman teach-back turn where Claude Code corrects a misconception about committing entries from previous terms." />
  </picture>
</p>

## Supported Runtimes

| Category | Runtimes / Providers | Notes |
| --- | --- | --- |
| **ACP Coding Agents** | Antigravity (`agy acp`), Claude Code (`claude-agent-acp`), Codex (`codex-acp`), OpenCode (`opencode acp`), GitHub Copilot (`copilot --acp`) | Persistent per-track sessions, live model/effort/mode pickers, approval cards, ACP v2 subagent & background shell chips, WSL support on Windows |
| **Grok Build (SDK)** | Grok Build (`@cursor/sdk`) | Bundled SDK runtime; authenticate with `GROK_BUILD_API_KEY`, `CURSOR_API_KEY`, or browser sign-in |
| **Local Models** | Ollama, llama.cpp server, LM Studio, custom loopback endpoint | Loopback-only guard; supports tool calling with automatic fallback |
| **Hosted APIs** | OpenRouter, OpenAI, Anthropic, custom endpoint | Keys stored server-side in OS keychain or encrypted `~/.mellon/secrets.enc` |

See [Runtimes & Providers](docs/runtimes.md) for install commands, command overrides (`~/.mellon/acp.config.json`), and `.env.local` options.

## Study Packs and live labs

Open **Tools → Study packs** to start with a 5-minute Starter exercise (*Will everyone fit?*) or jump into a deep Crucible challenge (*Tiled SRAM Attention*, *Replicated State Log*).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/study-packs-dark.png" />
    <img src="docs/images/study-packs-light.png" width="840" alt="The Study packs dialog lists Starter, Practitioner, Deep, and Research packs with Will everyone fit? selected alongside its task specification and Open live lab button." />
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/live-lab-dark.png" />
    <img src="docs/images/live-lab-light.png" width="840" alt="Mellon’s sandboxed live lab for Will everyone fit? shows all three boundary tests passing after fixing < 12 to <= 12, with Compare last two runs expanded and a Scar-Tissue share prompt." />
  </picture>
</p>

<details>
<summary>See a Python Crucible lab (Tiled SRAM Attention) running numerical-stability checks</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/python-lab-dark.png" />
    <img src="docs/images/python-lab-light.png" width="840" alt="Mellon’s Python 3 lab for Tiled SRAM Attention shows 1 of 3 tests passed, with OverflowError on the +1000 outlier check and ZeroDivisionError on the -1000 underflow check." />
  </picture>
</p>

</details>

## Study Skills

Five study skills live in `.agents/skills/` and load automatically for ACP agents running in this workspace:

| Skill | What it does | Mode |
| --- | --- | --- |
| [**Socratic Tutor**](.agents/skills/socratic-tutor/SKILL.md) | Probes your mental model one question at a time with a 4-level hint ladder and a transfer check. | `/explain`, `/code` |
| [**Feynman Teach-Back**](.agents/skills/feynman-teachback/SKILL.md) | Tests plain-language explanations for jargon, causal gaps, and edge cases. | `/feynman` |
| [**Active Recall Drill**](.agents/skills/active-recall-drill/SKILL.md) | Runs 4-tier drills from prediction to far transfer, with confidence checks. | `/quiz` |
| [**First-Principles Study**](.agents/skills/first-principles-study/SKILL.md) | Builds a dependency-ordered roadmap with an active gate at each milestone. | `/plan` |
| [**Crucible**](.agents/skills/crucible/SKILL.md) | Adversarial reinvention from day zero: breaks `v0 -> vK` designs with concrete kill traces before unmasking canonical terminology. | `/crucible` |

## Quick Start

Requires **Node.js 20+** and **pnpm**. Tutor turns also require either a local model server, an API key, or a supported ACP CLI.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

To run as a desktop app with Electron:

```bash
pnpm app:dev   # Dev server + Electron
pnpm app       # Production standalone build + Electron
pnpm package   # Build installers into release/ (Linux AppImage/deb, macOS dmg/zip, Windows NSIS)
```

Prebuilt installers are published on [GitHub Releases](https://github.com/sarvkk/mellon/releases). Read the bundled [release notes](CHANGELOG.md) in **Settings → Updates**. Packaged builds check for updates automatically. Open **Settings → Tools & Info** to check manually or restart after a download.

### Startup and the first prompt

First launch opens a skippable offline hash-table prediction. No provider or credentials are required for the exercise. It checks installed agents while the workspace loads and recommends models returned by a live probe. Once you select an agent and project, the first prompt can reuse the session that populated the model picker. Switching projects keeps their sessions separate. You can send a prompt while setup is still running.

See [how startup works](docs/architecture.md#startup-and-the-first-prompt) and the [cold-start measurements](PERF_LOG.md).

## Remote Access & MCP Gateway

Mellon's API stays loopback-only by default. To reach it from another device, set `MELLON_SESSION_TOKEN` on the server, open `https://<host>/?token=<token>` once to receive the HttpOnly session cookie, and use `Authorization: Bearer` or `x-mellon-token` for non-browser clients. Provider API keys stay server-side in the OS keychain or encrypted `~/.mellon/secrets.enc`.

External MCP clients can call `POST /api/mcp` (JSON-RPC 2.0 over HTTP, read-only `plan` mode by default) to list and invoke Mellon's built-in tools. See [Runtimes & Providers](docs/runtimes.md#mcp-passthrough-gateway).

## Documentation

- [Website](https://mellonlab.space/) — Live project site (hosted separately on Vercel)
- [Features](docs/features.md) — Walkthrough, learner profile, study modes, knowledge graph, notes, image annotator, custom fonts, projects, and recovery
- [Runtimes & Providers](docs/runtimes.md) — ACP CLIs, local/API HTTP providers, built-in tools, WSL, and MCP gateway
- [Keyboard Shortcuts](docs/shortcuts.md) — Default bindings and custom shortcut rebinding
- [Architecture & UI Stack](docs/architecture.md) — Directory layout, SQLite/FTS5 data layer, security boundaries, and component libraries
- [Releases & Update Logs](docs/releases.md) — Commit convention, manual release workflow, Electron packaging, and the in-app changelog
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
node bench/verify-study-session.mjs  # compare five study modes with the saved replay
node bench/startup-acp.mjs --suite=web --runs=10  # measure cold browser startup
```

## License

Code and documentation are licensed under the MIT License — see [LICENSE](LICENSE).

The Mellon name, logos, app icons, and brand artwork are not covered by the MIT License — see [TRADEMARK.md](TRADEMARK.md).

## Local review and optional sharing

In **Settings → Tools & Info**, choose a local reminder time. With notifications allowed, the running app checks the active project's review queue and offers Micro-Drill once per local day when concepts are due. Browser and desktop storage are separate. After revealing a recall answer, press 1–4 to focus a rating and Enter to save it. A passing lab offers a Scar-Tissue card with the number of failed attempts, passing checks and a Mellon link. Preview it before sharing. Native sharing includes a PNG where supported. The text fallback shares a pass message and link. Code, lab names and test output stay private.

In a multiple-choice quiz, focus an option, press its number and confirm with Enter. Open-ended questions still use the composer. At the end of a response, the thread shows its next scheduled concept and review time when available. Expand **Agent activity** to inspect reasoning, tools and plans in order of first appearance.

**App analytics are off by default**, including after an upgrade. Existing users see a one-time notice, and the optional checkbox on first launch and in Settings lets the local server send a random installation UUID, app starts and completed turns (agent category, study mode, outcome, duration bucket) via ingest.mellonlab.space to PostHog. Opting in helps us see which agents and study modes people use so we can improve Mellon. The ID links events across sessions. No study content, project identifiers, code, credentials, local learning counts or performance traces are sent. Disable it at any time, or set `DO_NOT_TRACK=1` or `MELLON_TELEMETRY_ENABLED=false`. See [data flow and setup](docs/architecture.md#optional-app-analytics) for network metadata and limitations. Hosted agents still receive your prompts and the context you provide.

For Windows, use the [latest release](https://github.com/sarvkk/mellon/releases/latest) only if a signed x64 Setup installer is available, otherwise use the source instructions above. Check its Authenticode signature and compare `Get-FileHash FILE -Algorithm SHA256` with the release checksum.
