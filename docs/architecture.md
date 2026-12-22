# Architecture & UI Stack

## Project Structure

```text
├── AGENTS.md                        # Workspace guide for coding and learning agents
├── LICENSE                          # MIT License
├── acp.config.json                  # ACP runtime definitions
├── components.json                  # shadcn/ui config (style: base-nova, Base UI)
├── docs/                            # Detailed documentation
├── electron/
│   ├── launch.cjs                   # Electron launcher (unsets ELECTRON_RUN_AS_NODE, Linux sandbox check)
│   └── main.cjs                     # Electron desktop shell (stable port, bounds, navigation guard)
├── public/brand/                    # App icon, README banner, and skill badges
├── scripts/
│   ├── postbuild-standalone.mjs     # Copies static assets & CHANGELOG.md into .next/standalone
│   └── run-tests.mjs                # Unit test runner (esbuild + node:test)
├── tests/                           # Unit tests for security boundaries, keybinds, changelog, exports
├── .agents/skills/                  # Study skills + UI/copywriting skills
└── src/
    ├── middleware.ts                # Loopback Host & same-origin API guard
    ├── app/
    │   ├── api/
    │   │   ├── acp/                 # status, models, stream, permission, usage, abort routes
    │   │   ├── projects/            # browse, inspect, mkdir, notes, tracks routes
    │   │   └── release/             # Offline changelog + optional GitHub update check
    │   ├── globals.css              # Tailwind v4 tokens, theme palettes, KaTeX & hljs styles
    │   ├── icon.png                 # App favicon
    │   ├── layout.tsx               # Root layout, theme init script, TooltipProvider, Sonner
    │   └── page.tsx                 # Main workspace
    ├── components/
    │   ├── beautiful-ui/            # PromptBar, SidebarNav, StreamingAnswer, ApprovalCard, ToolChips, ThinkingTrace, etc.
    │   ├── effects/                 # Restrained motion helpers
    │   ├── harness/                 # Onboarding, model picker, knowledge graph, notes, settings, usage, and inspector
    │   └── ui/                      # shadcn/ui components on @base-ui/react
    └── lib/
        ├── acp/                     # ACP v1 protocol, binaries, runtime pool, per-agent modules, usage store & analytics
        ├── llm/                     # providers.ts (browser-safe HTTP client) and tools.ts (server-only tools)
        ├── changelog.ts             # Offline CHANGELOG.md parser
        ├── keybinds.ts              # Built-in and custom keyboard shortcut store
        ├── project-registry.ts      # Server-side ~/.mellon/projects.json allowlist
        ├── learner-profile.ts       # Learner profile and generated tutoring prompt
        ├── knowledge-graph.ts       # Concept extraction and mastery rules
        ├── projects.ts              # Shared project types and storage keys
        ├── projects-server.ts       # Server-side instruction/skill scanner and prompt builder
        └── track-export.ts          # Markdown track export helpers
```

The knowledge graph and learner profile APIs live under
`src/app/api/knowledge-graph/` and `src/app/api/profile/`. The release API reads
the packaged changelog and can check GitHub Releases when the user asks.

## UI Stack

Built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, and **Tailwind CSS v4**. See [AGENTS.md](../AGENTS.md) and `.agents/skills/react-ui-stack/SKILL.md` for conventions.

- **Primitives:** Base UI (`@base-ui/react`) via shadcn `base-nova` (`render` prop, no Radix or Vaul).
- **Rendering & motion:** `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight`, `motion`, `@number-flow/react`, `cmdk`, `sonner`, `lucide-react`.
