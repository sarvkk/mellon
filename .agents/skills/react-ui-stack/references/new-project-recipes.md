# Project recipes

Contents
- Before any recipe
- A. SaaS app or dashboard
- B. Marketing or portfolio site
- C. AI chat or agent app
- D. Adding to an existing project
- E. Verifying the setup

Commands use pnpm. Swap in npm, yarn or bun if the project's lockfile says so; match the project's package manager rather than the one written here. Verified 20 December 2026.

## Before any recipe

1. Ask or infer: framework (Next.js, Vite, Remix, Astro, TanStack Start), whether Tailwind is present, and whether this is a new or existing project. If the user gave no subject at all, ask one short question; otherwise state assumptions in one line and proceed.
2. Run the scaffolder or inspect the repo before adding libraries.
3. Install only what the first screens need. Add more libraries when a feature calls for them.

## A. SaaS app or dashboard

Goal: dense, accessible app UI with minimal effects.

```bash
# 1. scaffold the framework (example: Next.js), then:
pnpm dlx shadcn@latest init            # Base UI by default; add -b radix to keep Radix

# 2. add shadcn components as the first screens need them (examples)
pnpm dlx shadcn@latest add button card table dialog dropdown-menu select input field

# add when the feature exists:
#   command (cmd+K palette), input-otp (verification codes), drawer + sheet (mobile panels),
#   sidebar, skeleton, chart (Recharts v3 charts)

# 3. dedicated libraries only when the feature exists
pnpm add sonner                         # toasts
pnpm add @number-flow/react             # animated KPI numbers, prices
pnpm add @tanstack/react-table          # data tables, together with shadcn `table`
pnpm add react-virtuoso                 # only when tables/lists pass ~1,000 rows
```

Wiring notes:
- Render `<Toaster />` once in the root layout.
- Put the command menu in a `CommandDialog` opened by a cmd+K listener you write. cmdk does not bind the shortcut.
- KPI cards: `<NumberFlow>` with `format`, `tabular-nums`, and `<NumberFlowGroup>` when a delta badge sits next to the number.
- Use the responsive Dialog/Drawer pattern for forms that must work on phones.
- Data tables: `shadcn add table` plus `@tanstack/react-table` (v9, feature-based via `tableFeatures`), following the shadcn data-table guide. `shadcn add data-table` is not a registry item.
- Tables over ~1,000 rows: render rows with Virtuoso (`TableVirtuoso` from `react-virtuoso`) instead of pagination hacks. Keep row ids stable and memoize row components so live updates do not re-render every row. For ordinary page-sized tables keep shadcn pagination.
- Charts: `pnpm dlx shadcn@latest add chart` (Recharts v3) with `accessibilityLayer`; give `ChartContainer` a height. Use Liveline (`pnpm add liveline`) only for a view where points stream in live and the chart scrolls with time; if Recharts is already installed, keep it for the other charts.
- Drag and drop: dnd kit (`pnpm add @dnd-kit/core @dnd-kit/sortable`). Shared client state: zustand (`pnpm add zustand`). Dark mode without flash: `pnpm add next-themes`, wrap the app in `ThemeProvider`, add `suppressHydrationWarning` on `<html>`.
- Skip animated registries here.

## B. Marketing or portfolio site

Goal: distinctive first impression, fast load.

```bash
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button card badge navigation-menu accordion

# visual layer: choose ONE primary source, follow its current docs
# Magic UI (free, MIT): pnpm dlx shadcn@latest add @magicui/<name>   (e.g. @magicui/marquee)
# Aceternity (free tier; paid All-Access blocks): pnpm dlx shadcn@latest add @aceternity/<name>
#   (e.g. @aceternity/aurora-background) or add https://ui.aceternity.com/registry/<name>.json
# Rare UI (rareui.com): pnpm dlx shadcn@latest add swamimalode07/rare-ui/<name>
# ShitUI, formerly RareUI (shitui.in):
#   pnpm dlx shadcn@latest add https://shitui.in/r/<name>.json
#   (or add "@shitui": "https://shitui.in/r/{name}.json" to components.json registries, then add @shitui/<name>)
# Do NOT use the stale `npx rareui@latest` CLI from the old RareUI.
```

Rules:
- One registry sets the look; use a second only for a single accent.
- Neither Rare UI nor ShitUI ships hero sections or pricing tables. For heroes use Magic UI, Aceternity or 21st.dev. For animated pricing cards use shadcn `card` with NumberFlow, or Aceternity's paid blocks.
- Keep one animation package (Motion, `motion/react`). If a component imports `framer-motion` and the rest use `motion`, fix the import rather than adding both.
- Lazy-load shaders and canvas effects, and avoid them in the first viewport on content pages.
- Provide a `prefers-reduced-motion` fallback (WCAG 2.3.3); many registry components ship none.
- Check licences before using paid templates or pages commercially: Aceternity All-Access is one-time ($169 1-year / $199 lifetime / $1,590 team; discounted prices change), Magic UI Pro is $199 one-time. Free tiers are MIT or the Aceternity License (no source redistribution or marketplace resale).
- Attribution is mandatory for some registries. ShitUI and Rare UI are free to use (no purchase) under MIT + Commons Clause + Attribution. ShitUI requires a credit with a link to https://shitui.in in the README, docs or credits. Rare UI requires a visible link to https://rareui.com in the shipped product (footer, about page, credits screen or README). Add it when you add the component, not at launch.
- Two unrelated libraries use the "Rare" name: Rare UI (rareui.com) and ShitUI, formerly RareUI (shitui.in). Confirm which one the user means before installing.
- Pricing tables with changing numbers: NumberFlow for monthly/yearly toggles.

## C. AI chat or agent app

Goal: streaming chat with agent status and approvals.

```bash
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button textarea card sheet drawer command skeleton
# AI Elements are registry source, not an npm package; add each part from its page, e.g. Chat:
pnpm dlx shadcn@latest add message-scroller message bubble input-group
# other AI Elements (prompt-input, reasoning, tool, plan, confirmation, sources ...) are listed at
# https://ui.shadcn.com/docs/ai-elements
pnpm add sonner
pnpm add next-themes                    # dark mode without flash
# optional: pnpm add @shadcn/helpers    # AI SDK / TanStack AI wiring helpers
```

Then layer in Beautiful UI patterns (copy the source from beautifului.dev, MIT) for what AI Elements lacks: approval cards with expiry, agent-ask prompts, tool chips, task plans, context cards for retrieved chunks, thinking states.

Wiring notes:
- Chat scrolling: use shadcn `message-scroller` (installed above). `MessageScrollerProvider autoScroll` follows streaming tokens while the reader is at the live edge and yields when they scroll up; `scrollAnchor={message.role === "user"}` on `MessageScrollerItem` keeps the new turn near the top; `defaultScrollPosition="last-anchor"` opens saved threads at the last turn; `scrollPreviousItemPeek={64}` keeps context visible; `MessageScrollerButton` jumps to latest/start; hooks `useMessageScroller`, `useMessageScrollerScrollable` and `useMessageScrollerVisibility` cover programmatic scrolling and visibility. Do not hand-roll sticky-bottom hooks, `ResizeObserver` or `scrollTop` math.
- `MessageScroller` fills its parent, so place it in a height-constrained container (`flex h-screen flex-col` with `className="flex-1"`).
- `message-scroller` owns scroll behaviour only. It does not manage messages, AI state, transport or persistence; wire it to the app's streaming layer and AI SDK.
- Long transcripts: `message-scroller` is documented as comfortable from hundreds to low thousands of turns (styled rows use `content-visibility: auto` with `contain-intrinsic-size`). At a few thousand turns, or if scrolling or layout lags, keep `MessageScrollerViewport` as the scroll element and let `@tanstack/react-virtual` (`useVirtualizer`) own the rows, as the message-scroller docs show; do not swap in Virtuoso or drop the scroller.
- Dark mode: `pnpm add next-themes`, wrap the root layout in `ThemeProvider`, add `suppressHydrationWarning` on `<html>` so the theme class does not cause a hydration warning.
- Toasts: render `<Toaster />` once in the root layout.
- `@shadcn/helpers` (`pnpm add @shadcn/helpers`) has AI SDK and TanStack AI exports; use it if the project uses those SDKs.
- Command menu is useful for model switching and slash commands (`/`); cmdk handles filtering.

## D. Adding to an existing project

1. Read `package.json` and `components.json`. Identify: primitive layer, toast library, drawer library, animation package, icon set, virtualizer, chart library.
2. Match it. Radix project: keep the Radix base (recorded in `components.json`; `add` has no `--base` flag), use `asChild`, and expect `shadcn add drawer` to install the Vaul-based drawer. Base UI project: use `render`, and `shadcn add drawer` installs the Base UI Drawer.
3. If the project has no shadcn, adding it with `shadcn init` is usually safe in a Tailwind project; check the Tailwind version and `components.json` aliases first. Pass `-b radix` if the project already uses Radix primitives.
4. Replace hand-rolled components one at a time, only when asked or when the user wants a cleanup. Do not rewrite unrelated code.
5. Keep existing picks: Vaul in a Radix project or existing Vaul code, another toast library, an installed chart library (e.g. Recharts) or virtualizer (e.g. `react-window`) unless the user asks to switch. Flag a better fit, do not churn the dependency.

To migrate a Radix-based shadcn project to Base UI, use shadcn's migration skill (`pnpm dlx skills add shadcn/ui`, then ask the agent to "migrate <component> to base-ui") one component at a time. It is optional; shadcn says no migration is required.

## E. Verifying the setup

- Type-check and build; fix `asChild`/`render` mismatches first, they are the commonest error.
- Tab through every new dialog, drawer and menu: focus is trapped, Escape closes, focus returns to the trigger.
- Test on a phone viewport, including the iOS Safari `body { position: relative; }` fix for the Base UI drawer.
- Toggle reduced-motion in the OS and confirm effects calm down.
- Confirm only one toast system, one primitive layer and one animation package are in `package.json`.
- If ShitUI or Rare UI components are shipped, confirm the required attribution is present (shitui.in link in README/docs/credits; visible rareui.com link in the product).
- If a list renders 1,000+ rows, confirm it is virtualized; if a chart streams live data, confirm it uses Liveline while static charts use Recharts.
- If next-themes is used, confirm `<html>` has `suppressHydrationWarning` and the theme does not flash on load.
