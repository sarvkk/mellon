/**
 * Allowlisted, non-sensitive URL navigation state.
 * Only static enum values are read from or written to `window.location.search`.
 * Local paths, search queries, prompts, and track titles are never placed in URLs.
 */

export type UrlPanel = "packs" | "graph" | "review";
export type PackDifficultyParam = "all" | "starter" | "practitioner" | "deep" | "research";
export type GraphViewParam = "2d" | "3d" | "queue";
export type GraphMasteryParam = "all" | "due" | "mastered" | "practiced" | "introduced" | "gap";
export type GraphScopeParam = "all" | "track";

export interface UrlNavState {
  panel?: UrlPanel;
  packDifficulty?: PackDifficultyParam;
  graphView?: GraphViewParam;
  graphMastery?: GraphMasteryParam;
  graphScope?: GraphScopeParam;
}

const PANELS = new Set<UrlPanel>(["packs", "graph", "review"]);
const PACK_DIFFICULTIES = new Set<PackDifficultyParam>(["all", "starter", "practitioner", "deep", "research"]);
const GRAPH_VIEWS = new Set<GraphViewParam>(["2d", "3d", "queue"]);
const GRAPH_MASTERIES = new Set<GraphMasteryParam>(["all", "due", "mastered", "practiced", "introduced", "gap"]);
const GRAPH_SCOPES = new Set<GraphScopeParam>(["all", "track"]);

export function parseUrlNavState(search: string): UrlNavState {
  const params = new URLSearchParams(search);
  const state: UrlNavState = {};

  const panel = params.get("panel") as UrlPanel | null;
  if (panel && PANELS.has(panel)) state.panel = panel;

  const packDifficulty = params.get("packDifficulty") as PackDifficultyParam | null;
  if (packDifficulty && PACK_DIFFICULTIES.has(packDifficulty)) state.packDifficulty = packDifficulty;

  const graphView = params.get("graphView") as GraphViewParam | null;
  if (graphView && GRAPH_VIEWS.has(graphView)) state.graphView = graphView;

  const graphMastery = params.get("graphMastery") as GraphMasteryParam | null;
  if (graphMastery && GRAPH_MASTERIES.has(graphMastery)) state.graphMastery = graphMastery;

  const graphScope = params.get("graphScope") as GraphScopeParam | null;
  if (graphScope && GRAPH_SCOPES.has(graphScope)) state.graphScope = graphScope;

  return state;
}

export function readUrlNavState(): UrlNavState {
  if (typeof window === "undefined") return {};
  return parseUrlNavState(window.location.search);
}

export function serializeUrlNavState(currentSearch: string, patch: Partial<Record<keyof UrlNavState, string | null | undefined>>): string {
  const params = new URLSearchParams(currentSearch);
  const apply = <T extends string>(key: keyof UrlNavState, allowed: Set<T>, defaultValue?: T) => {
    if (!(key in patch)) return;
    const raw = patch[key];
    if (!raw || raw === defaultValue || !allowed.has(raw as T)) {
      params.delete(key);
    } else {
      params.set(key, raw);
    }
  };

  apply("panel", PANELS);
  apply("packDifficulty", PACK_DIFFICULTIES, "all");
  apply("graphView", GRAPH_VIEWS, "2d");
  apply("graphMastery", GRAPH_MASTERIES, "all");
  apply("graphScope", GRAPH_SCOPES, "all");

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function patchUrlNavState(patch: Partial<Record<keyof UrlNavState, string | null | undefined>>): void {
  if (typeof window === "undefined") return;
  const nextSearch = serializeUrlNavState(window.location.search, patch);
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(null, "", nextUrl);
  }
}
