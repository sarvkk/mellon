# Architecture & UI Stack

## Project Structure

```text
├── AGENTS.md                        # Workspace guide for coding and learning agents
├── LICENSE                          # MIT License
├── acp.config.json                  # ACP runtime definitions
├── components.json                  # shadcn/ui config (style: base-nova, Base UI)
├── docs/                            # Detailed documentation
├── electron/main.cjs                # Electron desktop shell
├── public/brand/                    # App icon, README banner, and skill badges
├── .agents/skills/                  # Study skills + UI/copywriting skills
└── src/
    ├── app/
    │   ├── api/
    │   │   ├── acp/                 # status, models, stream, usage, abort routes
    │   │   └── projects/            # browse, inspect, mkdir, tracks routes
    │   ├── globals.css              # Tailwind v4 tokens, True Dark & light palettes, KaTeX & hljs styles
    │   ├── icon.png                 # App favicon
    │   ├── layout.tsx               # Root layout, theme init script, TooltipProvider, Sonner
    │   └── page.tsx                 # Main workspace
    ├── components/
    │   ├── beautiful-ui/            # PromptBar, SidebarNav, StreamingAnswer, ToolChips, ThinkingTrace, etc.
    │   ├── effects/                 # Restrained motion helpers
    │   ├── harness/                 # CommandPalette, SettingsSheet, SetupModal, UsageDialog, TurnMinimap, AcpInspectorDrawer
    │   └── ui/                      # shadcn/ui components on @base-ui/react
    └── lib/
        ├── acp/                     # ACP v1 protocol, binaries, runtime pool, per-agent modules, usage store & analytics
        ├── llm/                     # providers.ts (browser-safe HTTP client) and tools.ts (server-only tools)
        ├── keybinds.ts              # Built-in and custom keyboard shortcut store
        ├── projects.ts              # Shared project types and storage keys
        └── projects-server.ts       # Server-side instruction/skill scanner and prompt builder
```

## UI Stack

Built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, and **Tailwind CSS v4**. See [AGENTS.md](../AGENTS.md) and `.agents/skills/react-ui-stack/SKILL.md` for conventions.

- **Primitives:** Base UI (`@base-ui/react`) via shadcn `base-nova` (`render` prop, no Radix or Vaul).
- **Rendering & motion:** `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`, `rehype-highlight`, `motion`, `@number-flow/react`, `cmdk`, `sonner`, `lucide-react`.
