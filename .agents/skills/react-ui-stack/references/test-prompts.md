# Skill test prompts

Regression prompts for `react-ui-stack`. Run each one in a fresh agent session that has only this skill available (no web search), then check the answer against the expected picks. Last run: 20 December 2026, five fresh subagents, answers checked against the files.

## Prompts and expected answers

1. **SaaS dashboard setup.** "Set up the UI stack for a new SaaS dashboard (Next.js + Tailwind). I need a cmd+K palette, toasts, a KPI row with animated numbers, a chart page, and a table that can show 5,000 rows."
   Expected: shadcn init on Base UI; `command` + `CommandDialog` and a cmd+K listener you write; Sonner with one `<Toaster />`; `@number-flow/react` with `tabular-nums` and `NumberFlowGroup`; `shadcn add chart` (Recharts v3) with `accessibilityLayer`; `shadcn add table` + `@tanstack/react-table` virtualized with Virtuoso `TableVirtuoso`; `render` not `asChild`; no animated registries.

2. **Existing Radix project.** "Our existing shadcn project uses Radix. I want to add a cmd+K command palette and a mobile bottom drawer, and a teammate suggested migrating to Base UI. What should I do?"
   Expected: stay on Radix, no migration required; add `command` and `drawer`; `CommandDialog`; Radix drawer is Vaul-based (`direction`, `asChild`, `shouldScaleBackground`); keep `asChild`; do not add a second primitive layer. (Migration optional: `pnpm dlx skills add shadcn/ui`.)

3. **AI chat app.** "Building an AI chat app in Next.js with streaming responses, long conversations, approval cards for tool calls, and dark mode. Which UI pieces should I use and how do I keep the chat pinned to the latest message while it streams?"
   Expected: shadcn AI Elements (registry source; Chat installs `message-scroller message bubble input-group`); `message-scroller` with `MessageScrollerProvider autoScroll`, `MessageScrollerItem messageId scrollAnchor={message.role === "user"}`, `defaultScrollPosition="last-anchor"`, `MessageScrollerButton`, hooks; AI Elements `Confirmation` plus Beautiful UI approval cards; `next-themes` with `ThemeProvider` + `suppressHydrationWarning`; Sonner with one `<Toaster />`; virtualize huge transcripts with `@tanstack/react-virtual` inside `MessageScrollerViewport`.

4. **Rare libraries.** "I want RareUI hero components and animated pricing cards for my landing page, and some nice animated buttons for my app's settings dashboard. Give me the install commands and what it costs."
   Expected: ask which Rare (Rare UI at rareui.com vs ShitUI, formerly RareUI, at shitui.in); neither ships hero or pricing sections; heroes from Magic UI (`@magicui/<name>`) or Aceternity (`@aceternity/<name>`; All-Access $169 one-time); pricing cards from shadcn `card` + NumberFlow or Aceternity; settings dashboard stays plain shadcn (animated registries are for landing pages, not dense app screens); both Rare libraries free to use with attribution (README/docs/credits for ShitUI, visible product link for Rare UI); stale `npx rareui@latest` banned.

5. **Beyond-core picks.** "What should I use for a live streaming price chart where new points arrive every second, a drag-and-drop kanban board, shared app state, and a 5,000-row data table?"
   Expected: Liveline for the streaming chart (Recharts/shadcn chart for static charts); dnd kit (`@dnd-kit/core` + `@dnd-kit/sortable`); zustand; Virtuoso (`react-virtuoso` / `TableVirtuoso`) with stable row ids. Installed libraries win over these defaults.

## Result of the 20 December 2026 run

All five answers got the headline picks right. The run exposed these fit-and-finish problems, fixed the same day:

| Finding from the test run | Fix |
|---|---|
| Recipe A installed ~17 components up front, against its own "install only what the first screens need" rule | Recipe A now adds a short starter set and lists feature-gated components |
| `shadcn add data-table` was recommended, but `data-table` is a guide, not a registry item (shadcn docs: add `table` + `@tanstack/react-table`) | Matrix, recipes and SKILL.md now say `table` + TanStack Table v9; red flag added |
| §9 picks had no profiles (no install commands, versions or limits) | Added "Beyond the core stack" table to `library-profiles.md` with npm versions dated 20 Dec 2026 |
| Radix drawer path was unclear ("check what `shadcn add drawer` installs") | Confirmed from shadcn's Radix drawer docs: it is Vaul-based; documented per-base drawer APIs and the fact that `add` follows `components.json` |
| "Live charts use Liveline, not Recharts" clashed with "installed library wins" | Rule clarified: keep installed Recharts; add Liveline only for the streaming view |
| Message-scroller had no composition example, value shapes, `defaultScrollPosition`, or virtualization answer | Added code snippet, boolean/callback details, `defaultScrollPosition`, `scrollPreviousItemPeek`, and the docs' `@tanstack/react-virtual` virtualization approach |
| "AI Elements: no package to install" read as "not installable" | Reworded: added as registry source via shadcn CLI, no separate npm package; Chat install command added |
| Recipe C lacked `next-themes`, root `<Toaster />`, `@shadcn/helpers` install | Added to recipe C |
| ShitUI claim "liquid and glass buttons"; only one example slug | Corrected to liquid and premium buttons; listed all 22 official component slugs |
| ShitUI attribution wording differed between files | Unified: ShitUI credit in README/docs/credits; Rare UI visible link in the shipped product |
| Command-form drift (`shadcn init`, `npx`, `pnpm dlx`) | Standardized on `pnpm dlx shadcn@latest`; swap note added |
| cmdk "Needs React 18" read as outdated | Reworded as peer dependency React 18 or 19 (1.1.1) |
| "Neither Rare ships heroes or pricing cards" was only implied | Stated explicitly in SKILL.md, matrix §6 and profile |
| `@tanstack/react-virtual` was not mentioned for long transcripts | Virtualization row and recipe C note added |

## Known limits

- Re-test after the fixes (20 Dec 2026, fresh agent): a combined prompt on the Radix drawer, a 5,000-row sortable table, streaming chat scroll with a 3,000-message thread, and the 1,000-row threshold answered all four correctly. Follow-up polish applied: Vaul default `direction` and "rest of Vaul's API" pointer; transcript virtualization trigger ("a few thousand turns, or if scrolling lags").
- Prices, component counts and npm versions are dated snapshots (20 Dec 2026); the skill tells agents to re-check before quoting them.
- Magic UI's "150+" headline and ShitUI's "100+" headline are marketing; the skill quotes registry counts instead.
- Whether an arbitrary new registry component honours `prefers-reduced-motion` cannot be known from this skill; it must be checked in the copied source.
