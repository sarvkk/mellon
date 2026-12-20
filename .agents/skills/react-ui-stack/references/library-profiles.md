# Library profiles

Contents
- shadcn/ui
- Base UI
- Radix (Primitives and Themes)
- Sonner
- Vaul
- cmdk
- NumberFlow
- pick-ui-library (Emil Kowalski's skill)
- Beautiful UI
- Magic UI
- Aceternity UI
- Rare UI (rareui.com)
- ShitUI (formerly RareUI, shitui.in)
- 21st.dev
- Beyond the core stack (charts, tables, virtualization, drag and drop, state, styling, extras)

Re-verified 20 December 2026 against each library's own site, repository, npm registry or pricing page. Versions, prices and counts change; re-check before quoting them. npm versions are the `latest` tag on 20 Dec 2026. Commands use `pnpm dlx`; swap in `npx`, `yarn dlx` or `bunx` to match the project's package manager.

---

## shadcn/ui
https://ui.shadcn.com

**What it is.** Composable, accessible components copied into your repo as source (not an installed package), styled with Tailwind. A CLI adds components; a registry system lets others publish compatible components. CLI latest: 4.24.1 (4 Dec 2026).

**Primitive layers.** Component pages offer Base UI, React Aria and Radix UI tabs. Since 2 July 2026 new projects default to Base UI. React Aria became a first-class base on 17 July 2026 (`--base aria`). Radix is supported, not deprecated, and every update ships for both (except components that exist only in another base). The drawer differs by base: Base UI Drawer in Base UI projects, Vaul-based in Radix projects.

**Commands.**
- New project: `pnpm dlx shadcn@latest init` (Base UI default). Radix: add `-b radix` (or `--base radix`). React Aria: `--base aria`. `pnpm dlx shadcn@latest create` is an alias for `init`.
- Add a component: `pnpm dlx shadcn@latest add <name>` (e.g. `drawer`, `command`, `toast`, `input-otp`, `chart`, `table`, `message-scroller`). `add` has no `--base` flag; it follows the base in `components.json`.
- Agent skill: `pnpm dlx skills add shadcn/ui` (includes the Radix to Base UI migration skill).

**Beyond basics.** AI Elements: agentic UI patterns added as registry source through the shadcn CLI, with no separate npm package (Chat, Message, Prompt Input, Reasoning, Chain of Thought, Tool, Plan, Task, Queue, Confirmation, Checkpoint, Context, Sources, Inline Citation, File Tree, Subagent, Suggestion, Model Selector, Code Block, Terminal, Stack Trace, Test Results). Each page shows its install command; the Chat page installs `message-scroller message bubble input-group`. `@shadcn/react` (0.3.1, 31 Aug 2026; headless `message-scroller` and `questionnaire`), `@shadcn/helpers` (0.3.0, 16 Oct 2026; AI SDK and TanStack AI exports; `pnpm add @shadcn/helpers`), `chart` built on Recharts v3, a data-table guide (`table` + TanStack Table v9; `data-table` is not a registry item), form guides for React Hook Form, TanStack Form and Formisch, an MCP server for registries, `llms.txt`.

**Watch out.** You own the code, so upstream fixes do not arrive by themselves. Two registries can overwrite each other's `button`; read diffs before accepting an overwrite.

---

## Base UI
https://base-ui.com , npm `@base-ui/react`

**What it is.** Unstyled, accessible React primitives from the people behind Radix, Floating UI and Material UI. Stable: shadcn's July 2026 changelog cited 1.6.0 and 6M+ weekly downloads; npm latest is 1.10.0 (18 Dec 2026). Includes its own Drawer, Toast, Combobox and more.

**Use directly when** shadcn does not wrap what you need, or when building a design system with your own styling.

**API difference from Radix.** `render` prop replaces `asChild`. Data attributes for state and transitions (`data-swiping`, `data-starting-style`, `data-ending-style`). Has its own Drawer and Toast.

---

## Radix (Primitives and Themes)
https://www.radix-ui.com , npm `radix-ui` (1.9.1, 17 Dec 2026) , themes: `@radix-ui/themes` (3.3.0, 31 Jan 2026)

**Primitives.** The established headless layer shadcn originally used. Mature and widely deployed; not deprecated by shadcn. Keep it in existing projects. In shadcn's Radix base, `drawer` is built on Vaul; `command` is cmdk wrapped with Radix Dialog.

**Themes.** A separate, all-in-one styled library: `import "@radix-ui/themes/styles.css"; import { Theme, Button } from "@radix-ui/themes";`. Reasonable fast path when Tailwind is not in play.

**Watch out.** `asChild` is Radix's pattern. The Radix site credits WorkOS as its maker. shadcn itself advises against switching component libraries in a working production app, so do not start a migration just because Base UI is newer.

---

## Sonner
https://sonner.emilkowal.ski , npm `sonner` (2.0.8, 9 Aug 2026)

**What it is.** An opinionated toast component by Emil Kowalski.

```tsx
import { Toaster, toast } from 'sonner'
// render <Toaster /> once at the app root
toast('Event has been created')
toast.success('Saved')
```

**Features.** Types (default, success, info, warning, error, action, promise, custom), six positions, expandable stack (`expand`, `visibleToasts`), `richColors`, close button, headless mode.

**Watch out.** One `<Toaster />`. Do not combine with another toast system. Companion skill: `ask-sonner`.

---

## Vaul
https://vaul.emilkowal.ski , npm `vaul` (1.1.2, 14 Dec 2024 — no release since)

**What it is.** A drawer component for React by Emil Kowalski. Still the engine behind shadcn's drawer in Radix projects.

**Current status.** shadcn's Base UI drawer does not use Vaul and has its own API (`swipeDirection`, `snapPoints`, `render`). In a Radix project, `pnpm dlx shadcn@latest add drawer` installs the Vaul-based drawer (`direction`, `asChild`, `shouldScaleBackground`), so keep Vaul there and in existing Vaul code. For new Base UI projects use `shadcn add drawer`, not Vaul.

**Migration map (Vaul to shadcn Base UI drawer).** `direction="bottom"` to `swipeDirection="down"`, `asChild` to `render`, `activeSnapPoint`/`setActiveSnapPoint` to `snapPoint`/`onSnapPointChange`, `dismissible={false}` to `disablePointerDismissal`, `onAnimationEnd` to `onOpenChangeComplete`. `handleOnly`, `repositionInputs`, `shouldScaleBackground` have no direct equivalent.

---

## cmdk
https://cmdk.paco.me (redirects to https://github.com/dip/cmdk) , npm `cmdk` (1.1.1, 14 Mar 2025)

**What it is.** Fast, unstyled command menu, also usable as an accessible combobox. Composable parts: `Command`, `Command.Input`, `.List`, `.Item`, `.Group`, `.Empty`, `.Separator`, `.Loading`, `.Dialog`. Styled via `[cmdk-*]` data attributes.

**Facts to rely on.**
- You render items; it filters and ranks. Custom `filter`, `keywords` per item, or `shouldFilter={false}` for manual control.
- Peer dependency React 18 or 19 (1.1.1). Client component only. No React Native.
- No virtualization; good to about 2,000-3,000 items.
- It does not bind cmd+K; add your own listener.
- Animate list height with `--cmdk-list-height`.

**In shadcn.** `pnpm dlx shadcn@latest add command` wraps cmdk (confirmed on the Base UI component page, Dec 2026).

---

## NumberFlow
https://number-flow.barvian.me , npm `@number-flow/react` (0.6.2, 18 Jul 2026)

**What it is.** Animated number component. Dependency-free, accessible, customizable. Transitions automatically when `value` changes.

```tsx
import NumberFlow from '@number-flow/react'
<NumberFlow value={123} format={{ style: 'currency', currency: 'USD' }} suffix="/mo" />
```

**Props worth knowing.** `format` (Intl.NumberFormat options), `locales`, `prefix`/`suffix`, `trend`, `isolate`, `animated`, `digits` (e.g. clamp to 59 for clocks), `transformTiming`/`spinTiming`/`opacityTiming`, `plugins` (`continuous`), `respectMotionPreference` (default true), `nonce`.

**Limits.** No scientific or engineering notation. Non-Latin digits and RTL locales unsupported. Backgrounds and borders on the element do not scale smoothly. Changing digit `font-size` is difficult. Use `tabular-nums` and wrap neighbours in `NumberFlowGroup`.

---

## pick-ui-library (Emil Kowalski)
https://github.com/emilkowalski/skills , `npx skills add https://github.com/emilkowalski/skills --skill pick-ui-library`

**What it is.** A lookup skill that recommends one library for a task from Emil Kowalski's curated list, checks `package.json` first, and does not churn an existing dependency unless asked. Upstream commit 82d613b (17 Dec 2026), MIT licensed; license copy in `_upstream/emilkowalski-skills-LICENSE`. Upstream sets `disable-model-invocation: true`, so agents run it only when the user invokes it explicitly. That is why this skill folds its picks in.

**What it covers.** UI primitives (base-ui), command menus (cmdk), toasts (Sonner), drawers (Base UI Drawer), OTP (input-otp), control panels (Leva), animation (motion), animated numbers (NumberFlow), animated text (torph), 3D globes (Cobe), OG images (Satori), syntax highlighting (shiki), charts (Liveline for real-time/streaming, Recharts otherwise), drag and drop (dnd kit), virtualization (Virtuoso), state (zustand), styling (clsx, cva, next-themes). Its core picks agree with this skill's stack. The adjacent categories are folded into `references/decision-matrix.md` §9 and profiled below.

**Related skills in the same repo.** `ask-sonner`, `emil-design-eng`, `animate`, `review-animations`, `gestures`, `mobile-native`, `break-ui` (worst-case data testing), `animate-expo` (React Native) and more. Install all: `npx skills@latest add emilkowalski/skills`.

---

## Beautiful UI
https://beautifului.dev , MIT

**What it is.** A small library of heavily crafted copy-paste primitives for AI-native interfaces, made by the Turbo design studio. Loading and thinking states, streaming text with sources, approval cards (including expiry), agent asks, tool chips, task rows and plans, prompt bar, recommendation and context cards, diff and records tables, flowchart, insight cards, code block with diff, selection actions, agent screen and avatar, credential setup, automation sentence.

**Install.** No npm package or CLI; copy the source from each component page on beautifului.dev into the project.

**Use for** agent and human-in-the-loop products. **Skip for** general app chrome.

---

## Magic UI
https://magicui.design

**What it is.** Free, MIT-licensed animated components and effects built with React, TypeScript, Tailwind and Motion, pitched as a companion to shadcn/ui. The site says "150+ components and effects"; a count of the public registry on 18 Dec 2026 found about 79 distinct components (examples and variants inflate the headline).

**Install.** Follow Magic UI's installation (`pnpm dlx shadcn@latest init` sets up the `@magicui` namespace), then add components by name: `pnpm dlx shadcn@latest add @magicui/marquee`.

**Pro.** pro.magicui.design: $199 one-time Individual License for 50+ landing-page sections and 9+ templates; single templates $49; commercial use allowed, resale not allowed, non-refundable. Team pricing is not shown on the pricing page.

**Use for** landing-page polish.

---

## Aceternity UI
https://ui.aceternity.com

**What it is.** React, Tailwind and Motion library: 100+ free components (3D cards, beams, aurora and wavy backgrounds, bento grids, floating dock, tracing beam, sparkles, text effects, timeline), plus 200+ premium blocks (hero, feature, pricing, testimonial, CTA, navbar, footer, shaders), 5 full landing pages, 20 micro-interactions and 15+ templates. Installs via the shadcn CLI or an MCP server (MCP access is included in the free tier), so an agent can add components itself.

**Install.** `pnpm dlx shadcn@latest add @aceternity/<name>` (e.g. `@aceternity/aurora-background`) after adding the Aceternity namespace to `components.json`, or with no config: `pnpm dlx shadcn@latest add https://ui.aceternity.com/registry/<name>.json`.

**Cost (checked 20 Dec 2026).** Free components are free for personal and commercial use. All-Access is one-time payment, no subscription: 1-Year License $169 (regular $249; 1 year of access and updates), Lifetime $199 (regular $299), Team $1,590 for up to 10 people. Includes 200+ premium blocks, 15+ templates, 5 full landing pages, 20 interactions. Templates are also sold alone ($49–$79). Prices are shown discounted and change; check `ui.aceternity.com/pricing`.

**Licence.** `ui.aceternity.com/licence` (Aceternity License): unlimited end products, modification and multi-use allowed; redistributing the item as source or stock files, selling it on a marketplace, or building themes/templates to sell is prohibited. Third-party components inside an item keep their own licences.

---

## Rare UI
https://rareui.com , repo: swamimalode07/rare-ui

**What it is.** A shadcn registry of rare, single-file animated components, built with Next.js, Tailwind CSS and TypeScript. Separate project from ShitUI (formerly RareUI), despite the similar name. 36 components in `registry.json` on 20 Dec 2026 (37 entries including `utils`; the site says "35+"), across Display (folder component, code block, gravity letters, GitHub activity, step player, animated counter, voice note, FAQ, waitlist envelope, orbit list, subscription calendar, glow orb), AI kit (web search, AI status, prompt box, streaming response, model picker, task list), Navigation (bounce, hook and proximity sidebars, gooey nav, rail table of contents, family drawer), Inputs (duration picker, OTP input, password input, theme selector, emoji reaction, notification bell) and Feedback (toast, delete button, fluid orb, matrix orb, grid reveal, scroll progress). No hero sections or pricing tables.

**Install.** `pnpm dlx shadcn@latest add swamimalode07/rare-ui/<name>` (e.g. `fluid-orb`). For MCP, add `"@rare-ui": "https://raw.githubusercontent.com/swamimalode07/rare-ui/main/public/r/{name}.json"` to `components.json` under `registries`, run `pnpm dlx shadcn@latest mcp init --client claude`, then ask for `@rare-ui/fluid-orb`. Components land in `components/ui/`. Motion-based; the README says every component honours `prefers-reduced-motion`. Some components pull extra dependencies (`figma-squircle`, `flubber`, `react-use-measure`, `@radix-ui/react-slot`); `fluid-orb` is WebGL.

**Licence.** MIT + Commons Clause + Attribution (custom licence in the repo). Free to use (no purchase) in commercial projects, but any project shipping a component must credit Rare UI with a visible link to https://rareui.com (footer, about page, credits screen or README), and you may not resell or redistribute the components themselves.

**Watch out.** Active project (~2.8k GitHub stars, pushed daily in Dec 2026), but small and young. Because of the name collision with ShitUI, confirm which registry URL a component came from before installing.

---

## ShitUI (formerly RareUI)
https://shitui.in (formerly https://rareui.in) , repo: Codewithswappy/ShitUI

**What it is.** The library previously called RareUI (rareui.in) rebranded to ShitUI in November 2026. Free, source-available animated React components built with React 19+, Tailwind and Motion (`motion/react`): liquid and premium buttons, animated tabs, dynamic-island and floating navigation, liquid tooltip, toast tabs, loading spinner, text effects, 3D book, liquid-wave background, AI message feedback, chat onboarding, hold-to-delete, kinetic OTP input, split FAQ. Installs as source through the official shadcn CLI registry or MCP; files land in `components/shitui/`. No hero sections or pricing tables.

**Components (22 official, 20 Dec 2026).** `ai-message-feedback`, `animated-tab`, `book-3d`, `chat-onboarding`, `dynamic-island-nav`, `floating-navigation`, `hold-to-delete`, `interactive-contact-button`, `invite-field`, `kinetic-otp-input`, `liquid-button`, `liquid-tooltip`, `liquid-wave`, `loading-spinner`, `magnetic-scatter-text`, `premium-button`, `retro-pixel-button`, `sound-text`, `split-faq`, `toast-tabs`, `vapor-smoke-text`, `word-magnet`. The registry also has a `liquid-wave-lazy` variant (23 entries).

**Install.** `pnpm dlx shadcn@latest add @shitui/liquid-button` after adding `"@shitui": "https://shitui.in/r/{name}.json"` to `components.json` under `registries`, or with no config: `pnpm dlx shadcn@latest add https://shitui.in/r/liquid-button.json`. Dependencies: `motion`, `clsx`, `tailwind-merge` (plus `three` for the 3D components). The old `npx rareui@latest` CLI (npm `rareui` 0.1.6, last published Dec 2025) is stale — do not use it for new work.

**Counts (20 Dec 2026).** The intro page still claims "100+ premium components", but the docs catalog, `llms.txt` and registry agree on 22 official components. Treat the headline number as marketing.

**Licence.** MIT + Commons Clause + Attribution. Free to use (no purchase) in commercial apps, client projects and SaaS; you may not resell the components or registry itself; any use, distribution or public hosting must credit ShitUI with a link to https://shitui.in (README, docs or credits).

**Watch out.** Young project (~60 GitHub stars, active Dec 2026). Keep it to accents; read the code, test accessibility and keyboard use.

---

## 21st.dev
https://21st.dev

**What it is.** A community marketplace of React and Tailwind components, themes, templates, shaders, icons and small apps in shadcn registry format. Browse live, copy a prompt for your agent, or install by shadcn CLI, the 21st CLI (`npx @21st-dev/cli add ...`) or MCP. It also hosts mirrors of Aceternity UI, Magic UI, shadcn/ui and others.

**Cost and limits (checked 20 Dec 2026).** Free (Hobby): full browsing, 2 free copies per day, 5 Design Bug Bot reviews. Builder: $6/mo billed yearly ($8/mo billed quarterly) for unlimited component, theme and template installs plus unlimited MCP retrieval. Builder + AI: from $15/mo billed yearly (500 AI credits, up to 2,000). Team: $7.50/seat/mo billed yearly (Team Builder). Templates sold by authors are bought per template.

**Watch out.** Many authors, so style and quality vary and code is yours to review. It is the last stop in the precedence order, a search engine for components the main stack lacks.

---

## Beyond the core stack (from pick-ui-library)

Adjacent picks folded in from `pick-ui-library` (MIT, commit 82d613b, 17 Dec 2026). npm versions are `latest` on 20 December 2026. `pick-ui-library` names the picks; install commands and caveats here come from the libraries' own docs.

| Library | npm (version, date) | Use for | Watch out |
|---|---|---|---|
| Liveline | `liveline` (0.0.7, 12 Mar 2026) | Real-time / streaming charts where points arrive live and scroll with time: line, candlestick, multi-series | Young package (0.0.x), peer React >=18. Static or interactive dashboards stay on Recharts |
| Recharts | `recharts` (3.11.3, 29 Nov 2026) | General charts, interactive dashboards | Install via `pnpm dlx shadcn@latest add chart` (shadcn wrapper) or `pnpm add recharts`; add `accessibilityLayer` and a height on `ChartContainer` |
| TanStack Table | `@tanstack/react-table` (9.3.1, 12 Oct 2026) | Data table logic on top of shadcn `table` | v9 is feature-based: declare features with `tableFeatures(...)`; `shadcn add data-table` is not a registry item |
| Virtuoso | `react-virtuoso` (4.18.27, 17 Dec 2026) | Long lists, large tables (`TableVirtuoso`), feeds (1,000+ rows) | `pnpm add react-virtuoso`; keep row keys stable and memoize rows for live data |
| TanStack Virtual | `@tanstack/react-virtual` (3.15.4, 18 Dec 2026) | Virtualizing long chat transcripts inside `message-scroller` (`useVirtualizer`) | Use `MessageScrollerViewport` as the scroll element, per the shadcn message-scroller docs |
| dnd kit | `@dnd-kit/core` (6.3.1, 5 Dec 2024), `@dnd-kit/sortable` (10.0.0, 4 Dec 2024) | Drag and drop; sortable lists and kanban | `pnpm add @dnd-kit/core @dnd-kit/sortable`; sorting needs stable ids |
| zustand | `zustand` (5.1.0, 6 Nov 2026) | Shared client state | React 18+ |
| clsx | `clsx` (2.1.1, 23 Apr 2024) | Conditional `className` strings | |
| cva | `class-variance-authority` (0.7.1, 26 Nov 2024) | Typed, variant-driven Tailwind components | Composes with clsx; use when a component has real variants |
| next-themes | `next-themes` (0.4.6, 11 Mar 2025) | Theme switching / dark mode with no flash on load | Wrap the app in `ThemeProvider` and add `suppressHydrationWarning` on `<html>` |
| motion | `motion` (15.0.3, 15 Dec 2026) | General-purpose animation via `motion/react` | Plain CSS transitions for a simple hover or fade |
| torph | `torph` (0.2.0, 3 Dec 2026) | Animated text components | |
| Cobe | `cobe` (2.2.1, 15 Dec 2026) | 3D globes | |
| Satori | `satori` (0.67.1, 18 Dec 2026) | Dynamic OG images (HTML/CSS → SVG) | |
| shiki | `shiki` (4.6.1, 7 Dec 2026) | Syntax highlighting | |
| Leva | `leva` (0.10.1, 31 Oct 2025) | Customizable GUIs / control panels | Peer React 18 or 19 |
