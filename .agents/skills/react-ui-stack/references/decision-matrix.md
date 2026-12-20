# Decision matrix

Contents
1. Task to library map
2. Toast: Sonner or shadcn toast
3. Command menu vs combobox
4. Drawer vs dialog vs sheet
5. AI and agent interfaces
6. Marketing and visual effects
7. Edge cases
8. Quick red flags
9. Beyond the core stack (charts, lists, drag and drop, state, styling, extras)

Status: re-verified 20 December 2026 against primary sources (library docs, repos, npm, pricing pages). Version numbers, prices and component counts change, so verify before quoting them. Commands use `pnpm dlx`; swap in `npx`, `yarn dlx` or `bunx` to match the project's package manager.

## 1. Task to library map

"shadcn" below means the shadcn/ui component installed with `pnpm dlx shadcn@latest add <name>`, built on whichever primitive layer the project chose (Base UI by default for new projects; `-b radix` or `--base aria` on `init`).

| Task | Pick | Fallback / note |
|---|---|---|
| Dialog, alert dialog, popover, tooltip, hover card | shadcn | Base UI primitive if shadcn lacks the variant |
| Dropdown menu, context menu, menubar, navigation menu | shadcn | |
| Select, native select, combobox, date picker, calendar | shadcn | |
| Tabs, accordion, collapsible, toggle, toggle group, switch, checkbox, radio, slider, progress | shadcn | |
| Forms and field layout | shadcn `field` with React Hook Form or TanStack Form | shadcn documents both |
| Data table | shadcn `table` + TanStack Table (`@tanstack/react-table` v9) | `data-table` is a guide, not a registry item: `shadcn add table` then `pnpm add @tanstack/react-table`. Virtualize 1,000+ rows with Virtuoso `TableVirtuoso` (§9) |
| Sidebar, breadcrumb, pagination, resizable panels, scroll area | shadcn | |
| Charts | shadcn `chart` (Recharts v3) | Charts where points stream in live and the chart scrolls with time: Liveline (§9) |
| Toasts | Sonner | shadcn `toast` (Base UI) if the project wants zero extra dependencies |
| Command palette | cmdk via shadcn `command` | |
| Drawer, bottom sheet | shadcn `drawer` | Base UI projects get the Base UI Drawer; Radix projects get the Vaul-based drawer (see §4) |
| Side panel | shadcn `sheet` | |
| Animated numbers | NumberFlow | Plain text for sci notation, RTL, non-Latin digits |
| OTP input | shadcn `input-otp` | |
| Empty states, skeletons, spinners, kbd, badges | shadcn | |
| Chat / agent interface | shadcn AI Elements, `message-scroller` | Beautiful UI for extra patterns |
| Landing page sections | Magic UI, Aceternity blocks | 21st.dev heroes; Rare UI and ShitUI components (neither ships hero or pricing sections) |
| Animated backgrounds, shaders | Aceternity, 21st.dev shaders, Magic UI, ShitUI liquid wave, Rare UI fluid orb | Lazy-load, respect reduced motion |
| Micro-interactions | Aceternity interactions, Rare UI, ShitUI | |
| Theme / re-skin | `pnpm dlx shadcn@latest create`, 21st.dev themes | |
| Component not found anywhere | 21st.dev search, then hand-roll | Say which you did |

## 2. Toast: Sonner or shadcn toast

Both are legitimate. shadcn's Base UI registry ships its own `toast` (API: `toast.add({ title, description })`, `toast.promise`, `toast.close(id)`; types `success`, `info`, `warning`, `error`, `loading`; `actionProps` for actions). Sonner uses `toast('...')`, `toast.success()`, `toast.promise()`.

Default to **Sonner** when the user wants polished stacking, swipe dismissal and a one-line setup, or has no strong preference. Choose **shadcn toast** when the project is deliberately Base-UI-only and the user wants fewer dependencies, or needs headless control through Base UI's toast manager. Render `<Toaster />` once in the root layout.

Whatever the choice, use exactly one. If the repo already has one, keep it.

## 3. Command menu vs combobox

- **Command menu** (cmdk, shadcn `command`): a palette of actions and navigation, usually opened with cmd+K. Filters and ranks items for you.
- **Combobox** (shadcn `combobox`): choosing a value for a form field from a list.

If the user says "searchable dropdown" they almost always mean combobox. If they say "cmd+K", "quick actions" or "spotlight", they mean a command menu. A command menu can also be embedded in a popover to act as a combobox.

cmdk limits: no built-in virtualization, fine to roughly 2,000-3,000 items. Past that, set `shouldFilter={false}`, filter on the server or in your own code, and bring your own virtualization. For async results render `Command.Loading` and the items as they arrive. Nested "pages" are done with plain state (Escape or Backspace on empty input goes back).

## 4. Drawer vs dialog vs sheet

- **Dialog**: blocking decision or short form, desktop-first.
- **Drawer**: touch-friendly panel that swipes, with optional snap points. Best on mobile.
- **Sheet**: side panel for detail or settings on desktop.

For a modal that must work well on both, use the responsive pattern from the shadcn drawer docs: render a Dialog on desktop and a Drawer on mobile.

Which drawer `shadcn add drawer` installs depends on the project's base (checked 20 Dec 2026):
- **Base UI project** (the default): Base UI Drawer. No Vaul. API uses `swipeDirection`, `snapPoints`, `render`; add `body { position: relative; }` on iOS Safari.
- **Radix project**: the Vaul-based drawer (shadcn's Radix drawer docs say "built on top of Vaul"). API uses `direction`, `asChild`, `shouldScaleBackground`.

## 5. AI and agent interfaces

Order of preference:

1. **shadcn AI Elements** (ui.shadcn.com/docs/ai-elements): patterns for agentic interfaces, added as source through the shadcn registry — there is no separate npm package to install. Each is a composition of shadcn/ui components: Chat, Message, Prompt Input, Reasoning, Chain of Thought, Tool, Plan, Task, Queue, Confirmation, Checkpoint, Context, Sources, Inline Citation, File Tree, Subagent, Suggestion, Model Selector, Code Block, Terminal, Stack Trace, Test Results, and more. Install the parts a page needs with the command shown on each AI Elements page; for example the Chat page installs `pnpm dlx shadcn@latest add message-scroller message bubble input-group`. Same theme and primitives as the rest of the app. shadcn also publishes a chatbot template (Next.js, AI SDK, streaming chat, tool calls, web search, clarifying questions).
2. **Beautiful UI** (beautifului.dev, MIT): copy-paste primitives for agent products: loading and thinking states, streaming text with sources, approval cards (including expiry), agent asks, tool chips, task rows and plans, prompt bar with @ and / commands, recommendation and context cards, diff and records tables, flowcharts, insight cards, agent screen and avatar, credential setup, automation sentence. Copy the source from each component page; no package or CLI. Use it for human-in-the-loop and agent-status patterns shadcn does not cover.
3. **21st.dev** AI chat category for variations.

**Chat scrolling: use shadcn `message-scroller`.** Released June 2026; it is the scroll container for a conversation and AI Elements `Chat` is built on it. Install with `pnpm dlx shadcn@latest add message-scroller` (the Chat page adds `message bubble input-group` alongside it). The styled registry component wraps the headless `@shadcn/react` package (`@shadcn/react/message-scroller`, 0.3.1). Styled parts: `MessageScrollerProvider`, `MessageScroller`, `MessageScrollerViewport`, `MessageScrollerContent`, `MessageScrollerItem`, `MessageScrollerButton`.

```tsx
<MessageScrollerProvider autoScroll>
  <MessageScroller>
    <MessageScrollerViewport>
      <MessageScrollerContent>
        {messages.map((message) => (
          <MessageScrollerItem key={message.id} messageId={message.id} scrollAnchor={message.role === "user"}>
            <Message />
          </MessageScrollerItem>
        ))}
      </MessageScrollerContent>
    </MessageScrollerViewport>
    <MessageScrollerButton />
  </MessageScroller>
</MessageScrollerProvider>
```

It handles what chat UIs usually get wrong:

- **Streaming auto-follow.** `MessageScrollerProvider autoScroll` (boolean) keeps the view pinned to new content while the reader stays at the live edge, and yields as soon as the user scrolls up (wheel, touch, keyboard, scrollbar). Calling `scrollToEnd` or pressing `MessageScrollerButton` re-engages follow.
- **Turn anchoring.** `scrollAnchor` (boolean) on the user's `MessageScrollerItem` moves that turn near the top when a new turn starts; `scrollPreviousItemPeek={64}` keeps part of the previous turn visible.
- **Saved threads and history.** `defaultScrollPosition="last-anchor"` (or `"start"` / `"end"`) opens at the last meaningful turn; prepending older messages keeps the reader's place by default (`preserveScrollOnPrepend`); `data-pending-scroll` avoids a jump flash on reload.
- **Jumps and status.** `MessageScrollerButton` scrolls to start or end, is inert when there is nothing in that direction, and exposes `data-active`. Hooks: `useMessageScroller` (`scrollToMessage(messageId)`, `scrollToStart()`, `scrollToEnd()`), `useMessageScrollerScrollable` (`{ start, end }`), `useMessageScrollerVisibility` (`{ currentAnchorId, visibleMessageIds }`).
- **Performance and virtualization.** Styled items use `content-visibility: auto` and `contain-intrinsic-size`; docs call it comfortable from hundreds to low thousands of turns. Virtualization is left outside the primitive: when needed, use `MessageScrollerViewport` as the scroll element with `@tanstack/react-virtual` (`useVirtualizer`, `getScrollElement: () => viewportRef.current`), not Virtuoso.
- **Same API, three bases.** Ships for Base UI, Radix and React Aria; the headless parts in `@shadcn/react` use the same props.

Do not hand-roll a `useStickToBottom` hook, `ResizeObserver` or `scrollTop` math. MessageScroller owns scroll behaviour only — it does not own messages, AI state, transport, persistence or model state. Wire AI Elements, Beautiful UI and MessageScroller to the app's own streaming layer; none of them fetches data for you.

## 6. Marketing and visual effects

**Rule of thumb** (this skill's synthesis, not a rule the libraries state). Rationale: WCAG 2.3.3 Animation from Interactions requires non-essential interaction-triggered motion to be disableable; web.dev measures responsiveness with INP and a ~16.7 ms frame budget at 60 Hz; shader and WebGL components add main-thread and GPU cost. So: use animated registries on pages people look at — landing pages, hero sections and showcase pages. Keep dense app screens (settings, tables, forms, dashboards) on plain shadcn. If an effect ships anywhere, lazy-load it and honour `prefers-reduced-motion`.

| Source | Best for | Caveats (checked 20 Dec 2026) |
|---|---|---|
| Magic UI (magicui.design) | Animated components and effects for landing pages; companion to shadcn/ui; Motion + shadcn CLI | Install with `pnpm dlx shadcn@latest add @magicui/<name>` (e.g. `@magicui/marquee`) after Magic UI's `init` adds the `@magicui` registry. Free components are MIT. Site says "150+ components and effects"; the public registry held about 79 distinct components on 18 Dec 2026 (examples and variants inflate the headline). Pro (pro.magicui.design) is a $199 one-time Individual License for 50+ sections and 9+ templates; single templates $49; no resale, non-refundable |
| Aceternity UI (ui.aceternity.com) | Heroes, backgrounds, bento grids, 3D cards, interactions, full pages, templates; shadcn CLI and MCP install (MCP is in the free tier) | Install with `pnpm dlx shadcn@latest add @aceternity/<name>` (e.g. `@aceternity/aurora-background`) after adding the namespace, or `pnpm dlx shadcn@latest add https://ui.aceternity.com/registry/<name>.json`. Free: 100+ components. Paid All-Access is one-time, not a subscription: 1-Year License $169 (regular $249; 1 year of updates), Lifetime $199 (regular $299), Team $1,590 (up to 10 people). Includes 200+ premium blocks, 15+ templates, 5 landing pages, 20 interactions; templates also sold alone ($49–$79). Prices are frequently shown discounted — check ui.aceternity.com/pricing. Aceternity License permits end products and modification; prohibits redistributing source files or reselling on marketplaces |
| Rare UI (rareui.com) | AI kit (prompt box, streaming response, model picker, AI status, web search, task list), sidebars and navigation, OTP and password inputs, toast, theme selector, animated counter, voice note, fluid orb (WebGL), text effects | Separate project from ShitUI despite the name. Free to use (no purchase); attribution required. 36 components in `registry.json` on 20 Dec 2026 (site says "35+"); no hero or pricing sections. Install `pnpm dlx shadcn@latest add swamimalode07/rare-ui/<name>`; files land in `components/ui/`. Motion; README says components honour `prefers-reduced-motion`. Licence: MIT + Commons Clause + Attribution — must credit Rare UI with a visible link to rareui.com in the shipped product; no reselling components |
| ShitUI, formerly RareUI (shitui.in) | Distinctive buttons, tabs, navigation, tooltips, text effects, 3D book, liquid wave background, kinetic OTP input, AI message feedback, chat onboarding | The old `rareui.in` rebranded to ShitUI in Nov 2026; the `npx rareui@latest` CLI (npm `rareui` 0.1.6, Dec 2025) is stale — use `pnpm dlx shadcn@latest add @shitui/<name>` (registry alias `"@shitui": "https://shitui.in/r/{name}.json"`) or `pnpm dlx shadcn@latest add https://shitui.in/r/<name>.json`; files land in `components/shitui/`. Free to use (no purchase); attribution required. Motion (`motion/react`). Intro claims "100+" components, but docs, `llms.txt` and registry list 22 official components (23 registry entries) on 20 Dec 2026; no hero or pricing sections. MIT + Commons Clause + attribution: credit ShitUI with a link to shitui.in in README, docs or credits; no reselling the registry. Young project — accent-only |
| 21st.dev | Long tail: heroes, shaders, backgrounds, AI chats, themes, templates, icons; shadcn registry format; CLI and MCP | Many authors, uneven quality. Free (Hobby): browse, 2 copies per day, 5 Design Bug Bot reviews. Builder $6/mo billed yearly ($8 quarterly) for unlimited installs and MCP; Builder + AI from $15/mo billed yearly; Team $7.50/seat/mo billed yearly. Templates sold by authors are bought per template. Check each component's author and licence |

Pick one registry per page style so the look stays consistent. Mixing three libraries' hero effects produces a collage.

Neither Rare UI nor ShitUI ships hero sections or pricing tables. For heroes use Magic UI, Aceternity or 21st.dev; for animated pricing cards use shadcn `card` with NumberFlow, or Aceternity's paid blocks.

## 7. Edge cases

**Existing Radix-based shadcn project.** Stay on Radix. shadcn says Radix is not deprecated and every component update ships for both (except components that exist only in another base). Migrating is optional (shadcn offers an agent skill, `pnpm dlx skills add shadcn/ui`, that migrates one component at a time). Do not switch half a component family by accident. `init` accepts `-b radix` / `--base radix` so a bare init does not silently pick Base UI; `add` has no `--base` flag and follows the base recorded in `components.json`.

**Radix drawer.** `pnpm dlx shadcn@latest add drawer` in a Radix project installs the Vaul-based drawer (`direction`, `asChild`, `shouldScaleBackground`). The Base UI drawer props (`swipeDirection`, `snapPoints`, `render`) do not apply.

**New project that explicitly prefers Radix.** `pnpm dlx shadcn@latest init -b radix` (or `--base radix`).

**Heavy accessibility or internationalisation requirements.** shadcn's registry also has a React Aria base (first-class since 17 July 2026, alongside Base UI and Radix; select it with `--base aria` on `init`). Consider it when screen-reader depth, dates and locale handling matter more than API size. Commentary in the ecosystem describes React Aria as the most thorough on that front with the largest API surface; evaluate before committing.

**No Tailwind.** shadcn assumes Tailwind. Options: Radix Themes (all-in-one styled library, `import "@radix-ui/themes/styles.css"`, wrap in `<Theme>`), or Base UI with your own CSS since it is unstyled. Sonner, cmdk and NumberFlow work without Tailwind.

**Not React.** Everything here targets React. For Vue or Svelte there are community ports of shadcn, but verify they exist and are maintained before promising anything. Tell the user this stack does not apply directly.

**React Native or Expo.** None of these apply (cmdk states no React Native support). Emil Kowalski's `animate-expo` skill covers gestures, sheets and haptics for Expo.

**SSR and RSC.** cmdk and most interactive pieces are client components, so add `"use client"` at the boundary. NumberFlow supports SSR and hydration and accepts a `nonce` for CSP; for hash-based CSP it exports its style strings so they can be hashed. MessageScroller handles a server-rendered transcript jump with `data-pending-scroll` (see §5).

**Reduced motion.** NumberFlow respects `prefers-reduced-motion` by default (`respectMotionPreference`). Rare UI's README says its components honour it. Registry components from other sources often do not, so add a media-query or Motion `useReducedMotion` guard (WCAG 2.3.3).

**Backgrounds and borders on animated numbers.** NumberFlow cannot scale them smoothly during a transition. Use Motion layout animations around it for that.

**Mobile touch.** Prefer Drawer over Dialog for anything primarily used on phones, and add the iOS Safari `body { position: relative; }` fix for the Base UI drawer.

**Two libraries named Rare.** `ShitUI` (shitui.in) is the rebrand of `RareUI` (rareui.in, by Swapnil Kalambe). `Rare UI` (rareui.com, by Swami Malode) is a different registry. Their install commands and licences differ (see §6 and `library-profiles.md`). Confirm which one the user means before installing; both are free to use but require attribution.

**Licensing and cost.** shadcn, Base UI, Radix, Sonner, cmdk, NumberFlow, input-otp, Beautiful UI and the Magic UI free library are free and open source (mostly MIT; check each licence file). ShitUI and Rare UI are source-available under MIT + Commons Clause + attribution: free in commercial apps, but you must credit them (ShitUI: link to shitui.in in README/docs/credits; Rare UI: visible link to rareui.com in the shipped product) and may not resell the components themselves. Aceternity's free components follow the Aceternity License (end products allowed; no source redistribution or marketplace resale); All-Access plans start at $169 one-time. Magic UI Pro is $199 one-time. 21st.dev's free tier is 2 copies/day with paid plans from $6/month billed yearly. Mention cost and attribution duties before recommending a paid or attributed asset.

## 8. Quick red flags

- A hand-written `position: fixed` modal or a `div` with `onClick` acting as a dropdown.
- Two toast libraries, or two primitive layers, in one codebase without a migration plan.
- `asChild` in a Base UI project, or `render` in a Radix one.
- A shader or WebGL hero above the fold on a content page without lazy loading.
- Recommending a library without having looked at `package.json`.
- Hand-rolling chat scrolling (`useStickToBottom`, `ResizeObserver`, `scrollTop` math) instead of using `message-scroller`.
- Running `shadcn add data-table` (not a registry item) instead of `shadcn add table` plus `@tanstack/react-table`.
- Rendering a 1,000+ row list directly instead of using Virtuoso.
- Installing with `npx rareui@latest` (the stale pre-rebrand CLI) or mixing up shitui.in and rareui.com.
- Copying a ShitUI or Rare UI component without adding the required attribution.

## 9. Beyond the core stack (charts, lists, drag and drop, state, styling, extras)

These picks come from Emil Kowalski's `pick-ui-library` skill (MIT, upstream commit 82d613b, read 17 Dec 2026). That skill is user-invoked only, so its adjacent-category list is folded in here. Its core picks (Base UI, Base UI Drawer, cmdk, Sonner, input-otp, NumberFlow, motion) match this skill's stack. Install commands and package versions are in `library-profiles.md` ("Beyond the core stack").

| Task | Pick | Note |
|---|---|---|
| General charts (static or interactive dashboards) | shadcn `chart`, built on Recharts v3 | `pnpm dlx shadcn@latest add chart`; add `accessibilityLayer` for keyboard and screen-reader support and a height on `ChartContainer` |
| Real-time / streaming charts where points arrive live and the chart scrolls with time | Liveline (`liveline`) | Young package (`0.0.x`). Recharts stays the pick for static charts. If Recharts is already installed, keep it and add Liveline only for the streaming view rather than swapping chart libraries |
| Data tables | shadcn `table` + TanStack Table (`@tanstack/react-table` v9) | `shadcn add table` + `pnpm add @tanstack/react-table`; the `data-table` docs page is a guide |
| Virtualization: long lists, large tables, feeds (1,000+ rows) | Virtuoso (`react-virtuoso`) | Reach for it before pagination hacks. For tables use `TableVirtuoso`; keep row identity stable (id keys) and memoize row content for live data. Inside `message-scroller` transcripts use `@tanstack/react-virtual` as its docs show (see §5) |
| Drag and drop | dnd kit: `@dnd-kit/core` + `@dnd-kit/sortable` | Sortable lists and kanban boards need `@dnd-kit/sortable` too |
| Shared state management | zustand (`zustand`) | When a `useState`-per-component web of props appears |
| Conditional `className` strings | clsx | Ad-hoc class conditions |
| Type-safe, variant-driven Tailwind styling | cva (`class-variance-authority`) | Real variants (size, intent, state); composes with clsx |
| Theme switching / dark mode with no flash on load | next-themes | Wrap the app in `ThemeProvider` and add `suppressHydrationWarning` on `<html>` |
| General-purpose animation (springs, layout, enter/exit, gestures) | motion (`motion/react`) | Simple hover or fade → plain CSS transitions |
| Animated text components | torph | |
| 3D globes | Cobe | |
| Dynamic OG images (HTML/CSS → SVG) | Satori | |
| Syntax highlighting | shiki | |
| Customizable GUIs / control panels | Leva | |

**Common mismatches to catch**

- Toasts built by hand or with a modal library → Sonner.
- A `<div>`-based dropdown or dialog with manual focus handling → Base UI.
- Animating a number by re-rendering text → NumberFlow.
- Rendering a 1,000+ row list directly → Virtuoso.
- `shadcn add data-table` → there is no such registry item; add `table` and `@tanstack/react-table`.
- A `useState`-per-component web of props for shared state → zustand.
- Template-literal `className` ternaries three conditions deep → clsx (or cva if it is variant-shaped).
- A simple hover or fade pulling in motion → plain CSS transitions.

If `pick-ui-library` is also installed, its list is still the source for these categories; defer to it for anything newer.
