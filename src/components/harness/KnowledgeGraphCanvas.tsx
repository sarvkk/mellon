"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import * as THREE from "three";
import {
  Compass,
  Layers,
  Maximize2,
  Minus,
  PinOff,
  Plus,
  RotateCcw,
} from "lucide-react";
import {
  canonicalEdgeKey,
  MASTERY_COLORS,
  MASTERY_COLORS_LIGHT,
  type ConceptEdge,
  type ConceptNode,
  type ConceptRelation,
  type MasteryLevel,
} from "@/lib/knowledge-graph";
import {
  computeCommunities,
  computePrerequisiteLayers,
  loadGraphLayout,
  saveGraphLayout,
  seedNodePositions,
  type BlockingPathResult,
  type GraphLayoutMap,
  type NeighborhoodResult,
} from "@/lib/knowledge-graph-analytics";
import { cn } from "@/lib/utils";

const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), { ssr: false });
const ForceGraph3D = dynamic(() => import("react-force-graph-3d"), { ssr: false });

const MASTERY_RING_ALPHA: Record<MasteryLevel, number> = {
  mastered: 1,
  practiced: 0.88,
  introduced: 0.68,
  gap: 0.96,
};

const MASTERY_RING_WIDTH: Record<MasteryLevel, number> = {
  mastered: 2.3,
  practiced: 1.9,
  introduced: 1.5,
  gap: 2.2,
};

const RELATION_SHORT: Record<ConceptRelation, string> = {
  prerequisite: "prereq",
  part_of: "part of",
  contrasts_with: "contrasts",
  relates_to: "relates",
};

interface GraphNodeDatum {
  id: string;
  label: string;
  mastery: MasteryLevel;
  val: number;
  layer: number;
  degree: number;
  community: number;
  x?: number;
  y?: number;
  z?: number;
  fx?: number;
  fy?: number;
  fz?: number;
}

interface GraphLinkDatum {
  key: string;
  source: string | GraphNodeDatum;
  target: string | GraphNodeDatum;
  relation: ConceptRelation;
  weight: number;
  curvature: number;
}

interface ForceGraph2DHandle {
  zoomToFit?: (ms?: number, px?: number, nodeFilter?: (n: object) => boolean) => void;
  centerAt?: (x?: number, y?: number, ms?: number) => { x: number; y: number } | void;
  zoom?: (scale?: number, ms?: number) => number | void;
  d3Force?: (name: string, force?: unknown) =>
    | {
        strength?: (value: number) => unknown;
        distance?: (value: number | ((link: object) => number)) => unknown;
      }
    | undefined;
  d3ReheatSimulation?: () => void;
}

interface ForceGraph3DHandle {
  zoomToFit?: (ms?: number, px?: number, nodeFilter?: (n: object) => boolean) => void;
  cameraPosition?: (
    pos?: { x?: number; y?: number; z?: number },
    lookAt?: { x: number; y: number; z: number },
    ms?: number,
  ) => { x: number; y: number; z: number } | void;
  scene?: () => THREE.Scene;
  camera?: () => THREE.Camera;
  controls?: () => { enableDamping?: boolean; dampingFactor?: number; maxDistance?: number; minDistance?: number };
  d3Force?: (name: string, force?: unknown) =>
    | {
        strength?: (value: number) => unknown;
        distance?: (value: number | ((link: object) => number)) => unknown;
      }
    | undefined;
  d3ReheatSimulation?: () => void;
  refresh?: () => void;
}

export interface KnowledgeGraphCanvasHandle {
  fitView: () => void;
  focusNode: (id: string) => void;
  resetCamera: () => void;
  unpinAll: () => void;
  togglePinNode: (id: string) => boolean;
  isNodePinned: (id: string) => boolean;
}

interface ThemeColors {
  fg: string;
  bg: string;
  brand: string;
  isDark: boolean;
  mastery: Record<MasteryLevel, string>;
  due: string;
  frontier: string;
  blocker: string;
  edge: string;
  edgeMuted: string;
  edgePrereq: string;
  edgeContrast: string;
  edgeActive: string;
  labelBg: string;
}

interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  priority: number;
}

const DEFAULT_THEME: ThemeColors = {
  fg: "#dce2ec",
  bg: "#12151a",
  brand: "#6ba7d6",
  isDark: true,
  mastery: MASTERY_COLORS,
  due: "#e5a94c",
  frontier: "#4ade80",
  blocker: "#f87171",
  edge: "rgba(148, 163, 184, 0.32)",
  edgeMuted: "rgba(148, 163, 184, 0.14)",
  edgePrereq: "rgba(148, 163, 184, 0.52)",
  edgeContrast: "rgba(248, 113, 113, 0.62)",
  edgeActive: "#6ba7d6",
  labelBg: "rgba(18, 21, 26, 0.88)",
};

function resolveCssColor(el: HTMLElement, varName: string, fallback: string): string {
  const raw = getComputedStyle(el).getPropertyValue(varName).trim();
  if (!raw) return fallback;
  if (raw.startsWith("#") || raw.startsWith("rgb") || raw.startsWith("hsl")) return raw;
  // Resolve color-mix(...) via temporary style lookup when needed
  return raw;
}

class WebGLErrorBoundary extends React.Component<
  { onFallback2d?: () => void; children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { onFallback2d?: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : "3D renderer failed to initialize." };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2.5 bg-canvas px-6 text-center">
          <p className="text-[13px] font-medium text-ink">3D view unavailable</p>
          <p className="max-w-sm text-[11.5px] text-dim">{this.state.error}</p>
          {this.props.onFallback2d && (
            <button
              type="button"
              onClick={this.props.onFallback2d}
              className="rounded-md border border-line bg-panel px-3 py-1 text-[11.5px] font-medium text-ink hover:bg-panel-2"
            >
              Switch to 2D
            </button>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

let colorProbeCanvas: HTMLCanvasElement | null = null;

function resolveColorToCanvas(el: HTMLElement, cssExpr: string, fallback: string): string {
  if (!cssExpr) return fallback;
  try {
    const probe = document.createElement("span");
    probe.style.color = cssExpr;
    probe.style.display = "none";
    el.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    if (!computed) return fallback;
    if (computed.startsWith("rgb(") || computed.startsWith("rgba(") || computed.startsWith("#")) {
      return computed;
    }
    // Normalize modern CSS color(srgb ...) / oklch(...) into exact rgba(r, g, b, a)
    // so Three.js / three-forcegraph never misparse color(srgb ...) as opaque blue.
    if (!colorProbeCanvas) {
      colorProbeCanvas = document.createElement("canvas");
      colorProbeCanvas.width = 1;
      colorProbeCanvas.height = 1;
    }
    const ctx = colorProbeCanvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = computed;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      const alpha = Math.round((a / 255) * 1000) / 1000;
      return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return computed;
  } catch {
    return fallback;
  }
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function rectsOverlap(a: LabelRect, b: LabelRect, pad: number): boolean {
  return !(
    a.x + a.w + pad < b.x ||
    b.x + b.w + pad < a.x ||
    a.y + a.h + pad < b.y ||
    b.y + b.h + pad < a.y
  );
}

function createBoundedNodeCollideForce() {
  let simNodes: GraphNodeDatum[] = [];
  const force = (alpha: number) => {
    // Use spatial hash grid so collision stays O(N) instead of O(N^2)
    const cellSize = 44;
    const grid = new Map<string, GraphNodeDatum[]>();
    for (const n of simNodes) {
      const cx = Math.floor((n.x ?? 0) / cellSize);
      const cy = Math.floor((n.y ?? 0) / cellSize);
      const key = `${cx},${cy}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(n);
      else grid.set(key, [n]);
    }
    const strength = Math.min(0.75, alpha * 0.85);
    for (const n of simNodes) {
      if (n.fx !== undefined && n.fy !== undefined) continue;
      const nx = n.x ?? 0;
      const ny = n.y ?? 0;
      const nr = Math.sqrt(n.val) * 3.2 + 12;
      const cx = Math.floor(nx / cellSize);
      const cy = Math.floor(ny / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get(`${cx + ox},${cy + oy}`);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other === n) continue;
            const dx = nx - (other.x ?? 0) || 0.5;
            const dy = ny - (other.y ?? 0) || 0.5;
            const distSq = dx * dx + dy * dy;
            const minDist = nr + Math.sqrt(other.val) * 3.2 + 12;
            if (distSq < minDist * minDist && distSq > 0.001) {
              const dist = Math.sqrt(distSq);
              const push = ((minDist - dist) / dist) * 0.45 * strength;
              n.x = (n.x ?? 0) + dx * push;
              n.y = (n.y ?? 0) + dy * push;
            }
          }
        }
      }
    }
  };
  force.initialize = (nextNodes: GraphNodeDatum[]) => {
    simNodes = nextNodes;
  };
  return force;
}

function createSemanticZLayerForce(maxLayer: number, layerSpacing: number) {
  let simNodes: GraphNodeDatum[] = [];
  const halfSpan = (maxLayer * layerSpacing) / 2;
  const force = (alpha: number) => {
    const pull = Math.min(0.6, alpha * 0.9);
    for (const n of simNodes) {
      if (n.fz !== undefined) continue;
      const targetZ = n.layer * layerSpacing - halfSpan;
      const cz = n.z ?? targetZ;
      n.z = cz + (targetZ - cz) * pull;
    }
  };
  force.initialize = (nextNodes: GraphNodeDatum[]) => {
    simNodes = nextNodes;
  };
  return force;
}

export type GraphOverlayMode = "none" | "blockers" | "frontier" | "blindspots";

export interface KnowledgeGraphCanvasProps {
  canvasRef?: React.RefObject<KnowledgeGraphCanvasHandle | null>;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  mode: "2d" | "3d";
  selectedId: string | null;
  selectedEdgeKey?: string | null;
  dueIds?: ReadonlySet<string>;
  frontierIds?: ReadonlySet<string>;
  blindSpotIds?: ReadonlySet<string>;
  searchMatchIds?: ReadonlySet<string> | null;
  overlayMode?: GraphOverlayMode;
  blockingPath?: BlockingPathResult | null;
  neighborhood?: NeighborhoodResult | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge?: (edge: ConceptEdge | null) => void;
  onPinnedChange?: (pinnedCount: number) => void;
  onSelectedPinnedChange?: (pinned: boolean) => void;
  onRequest2dFallback?: () => void;
  onReady?: () => void;
}

export function KnowledgeGraphCanvas({
  canvasRef,
  nodes,
  edges,
  mode,
  selectedId,
  selectedEdgeKey = null,
  dueIds,
  frontierIds,
  blindSpotIds,
  searchMatchIds = null,
  overlayMode = "none",
  blockingPath = null,
  neighborhood = null,
  onSelectNode,
  onSelectEdge,
  onPinnedChange,
  onSelectedPinnedChange,
  onRequest2dFallback,
  onReady,
}: KnowledgeGraphCanvasProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const fg2dRef = React.useRef<ForceGraph2DHandle | null>(null);
  const fg3dRef = React.useRef<ForceGraph3DHandle | null>(null);
  const overlay3dCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const hasFitted2dRef = React.useRef(false);
  const hasFitted3dRef = React.useRef(false);
  const [layoutMap, setLayoutMap] = React.useState<GraphLayoutMap>(() => loadGraphLayout());
  const layoutRef = React.useRef<GraphLayoutMap>(layoutMap);
  const measureCacheRef = React.useRef<Map<string, number>>(new Map());
  const placedLabelsRef = React.useRef<Map<string, LabelRect>>(new Map());
  const stratumGroupRef = React.useRef<THREE.Group | null>(null);
  const threeCacheRef = React.useRef<{
    ringGeo: THREE.TorusGeometry;
    dueRingGeo: THREE.TorusGeometry;
    gapGeo: THREE.OctahedronGeometry;
    materials: Map<string, THREE.MeshStandardMaterial>;
  } | null>(null);

  const [fg2dReady, setFg2dReady] = React.useState(false);
  const [fg3dReady, setFg3dReady] = React.useState(false);
  const [layered3d, setLayered3d] = React.useState(true);
  const [layout3dRev, setLayout3dRev] = React.useState(0);
  const [size, setSize] = React.useState({ width: 640, height: 480 });
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = React.useState<string | null>(null);
  const [theme, setTheme] = React.useState<ThemeColors>(DEFAULT_THEME);

  React.useEffect(() => {
    layoutRef.current = layoutMap;
  }, [layoutMap]);

  React.useEffect(() => {
    onSelectedPinnedChange?.(Boolean(selectedId && Object.hasOwn(layoutMap, selectedId) && layoutMap[selectedId]?.pinned));
  }, [selectedId, layoutMap, onSelectedPinnedChange]);

  const attachFg2d = React.useCallback(
    (instance: ForceGraph2DHandle | null) => {
      if (fg2dRef.current !== instance) {
        hasFitted2dRef.current = false;
      }
      fg2dRef.current = instance;
      setFg2dReady(Boolean(instance));
      if (instance) onReady?.();
    },
    [onReady],
  );

  const attachFg3d = React.useCallback(
    (instance: ForceGraph3DHandle | null) => {
      if (fg3dRef.current !== instance) {
        hasFitted3dRef.current = false;
      }
      fg3dRef.current = instance;
      setFg3dReady(Boolean(instance));
      if (instance) onReady?.();
    },
    [onReady],
  );

  // Read semantic CSS tokens dynamically across all light/dark/OLED presets
  React.useEffect(() => {
    const readTheme = () => {
      const el = containerRef.current;
      if (!el) return;
      const isDark = document.documentElement.classList.contains("dark");
      const fallbackMastery = isDark ? MASTERY_COLORS : MASTERY_COLORS_LIGHT;
      const fg = resolveColorToCanvas(el, resolveCssColor(el, "--fg", isDark ? "#dce2ec" : "#22211d"), isDark ? "#dce2ec" : "#22211d");
      const bg = resolveColorToCanvas(el, resolveCssColor(el, "--bg", isDark ? "#12151a" : "#f3f1eb"), isDark ? "#12151a" : "#f3f1eb");
      const brand = resolveColorToCanvas(el, resolveCssColor(el, "--brand", isDark ? "#6ba7d6" : "#7d6129"), isDark ? "#6ba7d6" : "#7d6129");
      const introduced = resolveColorToCanvas(el, resolveCssColor(el, "--kg-introduced", fallbackMastery.introduced), fallbackMastery.introduced);
      const practiced = resolveColorToCanvas(el, resolveCssColor(el, "--kg-practiced", fallbackMastery.practiced), fallbackMastery.practiced);
      const mastered = resolveColorToCanvas(el, resolveCssColor(el, "--kg-mastered", fallbackMastery.mastered), fallbackMastery.mastered);
      const gap = resolveColorToCanvas(el, resolveCssColor(el, "--kg-gap", fallbackMastery.gap), fallbackMastery.gap);
      const due = resolveColorToCanvas(el, resolveCssColor(el, "--kg-due", isDark ? "#e5a94c" : "#b4690e"), isDark ? "#e5a94c" : "#b4690e");
      const frontier = resolveColorToCanvas(el, resolveCssColor(el, "--kg-frontier", mastered), mastered);
      const blocker = resolveColorToCanvas(el, resolveCssColor(el, "--kg-blocker", gap), gap);
      const edge = resolveColorToCanvas(el, resolveCssColor(el, "--kg-edge", isDark ? "rgba(148,163,184,0.28)" : "rgba(71,85,105,0.34)"), isDark ? "rgba(148,163,184,0.28)" : "rgba(71,85,105,0.34)");
      const edgeMuted = resolveColorToCanvas(el, resolveCssColor(el, "--kg-edge-muted", isDark ? "rgba(148,163,184,0.12)" : "rgba(71,85,105,0.15)"), isDark ? "rgba(148,163,184,0.12)" : "rgba(71,85,105,0.15)");
      const edgePrereq = resolveColorToCanvas(el, resolveCssColor(el, "--kg-edge-prereq", isDark ? "rgba(148,163,184,0.48)" : "rgba(71,85,105,0.52)"), isDark ? "rgba(148,163,184,0.48)" : "rgba(71,85,105,0.52)");
      const edgeContrast = resolveColorToCanvas(el, resolveCssColor(el, "--kg-edge-contrast", gap), gap);
      const edgeActive = resolveColorToCanvas(el, resolveCssColor(el, "--kg-edge-active", brand), brand);
      const labelBg = resolveColorToCanvas(el, resolveCssColor(el, "--kg-label-bg", bg), bg);

      setTheme({
        fg,
        bg,
        brand,
        isDark,
        mastery: { introduced, practiced, mastered, gap },
        due,
        frontier,
        blocker,
        edge,
        edgeMuted,
        edgePrereq,
        edgeContrast,
        edgeActive,
        labelBg,
      });
    };
    readTheme();
    const observer = new MutationObserver(readTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nodeIds = React.useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);

  const layerInfo = React.useMemo(
    () => computePrerequisiteLayers(nodes, edges),
    [nodes, edges],
  );

  const communityInfo = React.useMemo(
    () => computeCommunities(nodes, edges, 16),
    [nodes, edges],
  );

  const edgeByKey = React.useMemo(() => {
    const map = new Map<string, ConceptEdge>();
    for (const e of edges) {
      map.set(canonicalEdgeKey(e.source, e.target, e.relation), e);
    }
    return map;
  }, [edges]);

  const layerSpacing = 78;

  const graphData = React.useMemo(() => {
    const degree = new Map<string, number>();
    const pairCounts = new Map<string, number>();
    const validRaw: ConceptEdge[] = [];
    for (const e of edges) {
      if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
      const pk = e.source <= e.target ? `${e.source}|${e.target}` : `${e.target}|${e.source}`;
      pairCounts.set(pk, (pairCounts.get(pk) ?? 0) + 1);
      validRaw.push(e);
    }

    const pairIndex = new Map<string, number>();
    const validLinks: GraphLinkDatum[] = validRaw.map((e) => {
      const pk = e.source <= e.target ? `${e.source}|${e.target}` : `${e.target}|${e.source}`;
      const total = pairCounts.get(pk) ?? 1;
      const idx = pairIndex.get(pk) ?? 0;
      pairIndex.set(pk, idx + 1);
      let curvature: number;
      if (total === 1) {
        curvature = e.relation === "contrasts_with" ? 0.2 : 0.1;
      } else {
        const lane = idx - (total - 1) / 2;
        curvature = lane * 0.18 || 0.08;
      }
      return {
        key: canonicalEdgeKey(e.source, e.target, e.relation),
        source: e.source,
        target: e.target,
        relation: e.relation,
        weight: e.weight,
        curvature,
      };
    });

    const seeded = seedNodePositions(nodes, edges, layoutMap);
    const halfSpan = (layerInfo.maxLayer * layerSpacing) / 2;

    const graphNodes: GraphNodeDatum[] = nodes.map((n) => {
      const deg = degree.get(n.id) ?? 0;
      const pos = seeded.get(n.id) ?? { x: 0, y: 0 };
      const layer = layerInfo.layerByNode.get(n.id) ?? 0;
      const z =
        layered3d && layerInfo.hasHierarchy
          ? layer * layerSpacing - halfSpan
          : ((deg % 5) - 2) * 24;
      return {
        id: n.id,
        label: n.label,
        mastery: n.mastery,
        degree: deg,
        layer,
        community: communityInfo.communityByNode.get(n.id) ?? 0,
        val: Math.max(2.6, Math.min(10, 2.6 + deg * 0.9 + n.evidence.length * 0.6)),
        x: pos.x,
        y: pos.y,
        z,
        ...(pos.pinned ? { fx: pos.x, fy: pos.y } : {}),
      };
    });
    // Reference layout3dRev so toggling 3D layering cleanly creates a fresh graphData
    // (which reheats three-forcegraph without calling its buggy d3ReheatSimulation()).
    void layout3dRev;
    return { nodes: graphNodes, links: validLinks };
  }, [nodes, edges, nodeIds, layerInfo, communityInfo, layoutMap, layered3d, layout3dRev]);

  const graphNodeMap = React.useMemo(() => {
    const map = new Map<string, GraphNodeDatum>();
    for (const n of graphData.nodes) map.set(n.id, n);
    return map;
  }, [graphData.nodes]);

  const persistCurrentPositions = React.useCallback(() => {
    const next: GraphLayoutMap = { ...layoutRef.current };
    for (const n of graphData.nodes) {
      if (typeof n.x === "number" && Number.isFinite(n.x) && typeof n.y === "number" && Number.isFinite(n.y)) {
        const wasPinned = Boolean(next[n.id]?.pinned || (n.fx !== undefined && n.fy !== undefined));
        next[n.id] = {
          x: Math.round(n.x * 10) / 10,
          y: Math.round(n.y * 10) / 10,
          ...(wasPinned ? { pinned: true } : {}),
        };
      }
    }
    layoutRef.current = next;
    saveGraphLayout(next);
  }, [graphData.nodes]);

  const pinnedCount = React.useMemo(() => {
    let count = 0;
    for (const n of nodes) {
      if (layoutMap[n.id]?.pinned) count += 1;
    }
    return count;
  }, [nodes, layoutMap]);

  React.useEffect(() => {
    onPinnedChange?.(pinnedCount);
  }, [pinnedCount, onPinnedChange]);

  // Viewport-clamped fit padding: never goes negative on narrow/mobile viewports
  const fitPadding = React.useMemo(() => {
    const minDim = Math.min(size.width, size.height);
    return Math.max(28, Math.min(96, Math.floor(minDim * 0.14)));
  }, [size.width, size.height]);

  // Configure 2D forces (O(N) spatial hash collide instead of O(N^2) label spread)
  React.useEffect(() => {
    const fg = fg2dRef.current;
    if (mode !== "2d" || !fg) return;
    const count = graphData.nodes.length;
    const charge = count > 250 ? -150 : count > 80 ? -210 : -260;
    fg.d3Force?.("charge")?.strength?.(charge);
    fg.d3Force?.("link")?.distance?.((rawLink: object) => {
      const l = rawLink as GraphLinkDatum;
      if (l.relation === "prerequisite") return 96;
      if (l.relation === "part_of") return 74;
      return 108;
    });
    fg.d3Force?.("collide", createBoundedNodeCollideForce());
    fg.d3Force?.("label-spread", null);
    // Only reheat strongly if there are unpositioned nodes
    const hasUnpositioned = graphData.nodes.some((n) => !layoutRef.current[n.id]);
    if (hasUnpositioned || !hasFitted2dRef.current) {
      fg.d3ReheatSimulation?.();
    }
  }, [graphData, mode, fg2dReady]);

  // Configure 3D forces, depth fog, orbit damping, and subtle horizontal prerequisite stratum rings
  React.useEffect(() => {
    const fg = fg3dRef.current;
    if (mode !== "3d" || !fg) return;
    const count = graphData.nodes.length;
    fg.d3Force?.("charge")?.strength?.(count > 250 ? -120 : -190);
    fg.d3Force?.("link")?.distance?.((rawLink: object) => {
      const l = rawLink as GraphLinkDatum;
      return l.relation === "prerequisite" ? 78 : 92;
    });
    if (layered3d && layerInfo.hasHierarchy) {
      fg.d3Force?.("z-layer", createSemanticZLayerForce(layerInfo.maxLayer, layerSpacing));
    } else {
      fg.d3Force?.("z-layer", null);
    }
    // NOTE: Do NOT call fg.d3ReheatSimulation() on three-forcegraph@1.44.5 — its
    // implementation calls `state.resetCountdown()` instead of `this.resetCountdown()`,
    // throwing TypeError at runtime. Updating graphData already reheats cleanly.

    const controls = fg.controls?.();
    if (controls) {
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 40;
      controls.maxDistance = 1600;
    }

    const scene = fg.scene?.();
    if (scene) {
      scene.fog = new THREE.FogExp2(theme.bg, theme.isDark ? 0.0011 : 0.00085);

      // Clean up old stratum guides
      if (stratumGroupRef.current) {
        scene.remove(stratumGroupRef.current);
        stratumGroupRef.current.traverse((obj) => {
          if (obj instanceof THREE.Line || obj instanceof THREE.Mesh) {
            obj.geometry?.dispose();
            const mat = obj.material;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else mat?.dispose();
          }
        });
        stratumGroupRef.current = null;
      }

      if (layered3d && layerInfo.hasHierarchy && layerInfo.maxLayer > 0) {
        const group = new THREE.Group();
        const halfSpan = (layerInfo.maxLayer * layerSpacing) / 2;
        const radius = Math.max(130, Math.min(340, 80 + Math.sqrt(count) * 26));
        const segments = 64;
        const ringColor = new THREE.Color(theme.fg);

        for (let l = 0; l <= layerInfo.maxLayer; l++) {
          const z = l * layerSpacing - halfSpan;
          const pts: THREE.Vector3[] = [];
          for (let s = 0; s <= segments; s++) {
            const theta = (s / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(theta) * radius, Math.sin(theta) * radius, z));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const mat = new THREE.LineBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: theme.isDark ? 0.1 : 0.12,
          });
          group.add(new THREE.Line(geo, mat));
        }
        scene.add(group);
        stratumGroupRef.current = group;
      }
    }
  }, [graphData, mode, fg3dReady, layered3d, layerInfo, theme.bg, theme.fg, theme.isDark]);

  // Clean up Three.js cached geometries/materials on unmount
  React.useEffect(() => {
    return () => {
      const cache = threeCacheRef.current;
      if (cache) {
        cache.ringGeo.dispose();
        cache.dueRingGeo.dispose();
        cache.gapGeo.dispose();
        for (const mat of cache.materials.values()) mat.dispose();
        threeCacheRef.current = null;
      }
    };
  }, []);

  const getThreeCache = React.useCallback(() => {
    if (!threeCacheRef.current) {
      threeCacheRef.current = {
        ringGeo: new THREE.TorusGeometry(1.45, 0.14, 10, 28),
        dueRingGeo: new THREE.TorusGeometry(1.75, 0.09, 8, 24),
        gapGeo: new THREE.OctahedronGeometry(1.18, 0),
        materials: new Map(),
      };
    }
    return threeCacheRef.current;
  }, []);

  const getCachedMaterial = React.useCallback(
    (key: string, color: string, emissiveIntensity = 0.25, opacity = 0.92) => {
      const cache = getThreeCache();
      const fullKey = `${key}:${color}:${emissiveIntensity}:${opacity}`;
      const existing = cache.materials.get(fullKey);
      if (existing) return existing;
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        emissive: new THREE.Color(color),
        emissiveIntensity,
        roughness: 0.35,
        metalness: 0.1,
        transparent: opacity < 0.99,
        opacity,
      });
      cache.materials.set(fullKey, mat);
      return mat;
    },
    [getThreeCache],
  );

  // Determine focus, spotlight, and highlight sets
  const focusId = hoveredId ?? selectedId;
  const hasSearchSpotlight = Boolean(searchMatchIds && searchMatchIds.size > 0);
  const hasBlockingHighlight = Boolean(blockingPath && blockingPath.pathNodeIds.size > 0);

  const directNeighbors = React.useMemo(() => {
    if (!focusId) return null;
    if (neighborhood && focusId === selectedId) {
      return neighborhood;
    }
    const nodeSet = new Set<string>([focusId]);
    const incident = new Set<string>();
    for (const e of edges) {
      if (e.source === focusId) {
        nodeSet.add(e.target);
        incident.add(canonicalEdgeKey(e.source, e.target, e.relation));
      } else if (e.target === focusId) {
        nodeSet.add(e.source);
        incident.add(canonicalEdgeKey(e.source, e.target, e.relation));
      }
    }
    return {
      nodeIds: nodeSet,
      hopByNode: new Map<string, number>(),
      directIncidentEdgeKeys: incident,
      subgraphEdgeKeys: incident,
    };
  }, [focusId, selectedId, neighborhood, edges]);

  const isNodeEmphasized = React.useCallback(
    (id: string): boolean => {
      if (id === selectedId || id === hoveredId) return true;
      if (hasSearchSpotlight && searchMatchIds!.has(id)) return true;
      if (overlayMode === "blockers") {
        if (hasBlockingHighlight) return blockingPath!.pathNodeIds.has(id);
        const n = graphNodeMap.get(id);
        return Boolean(n && (n.mastery === "gap" || dueIds?.has(id)));
      }
      if (overlayMode === "frontier") return Boolean(frontierIds?.has(id));
      if (overlayMode === "blindspots") return Boolean(blindSpotIds?.has(id));
      if (directNeighbors) return directNeighbors.nodeIds.has(id);
      return true;
    },
    [
      selectedId,
      hoveredId,
      hasSearchSpotlight,
      searchMatchIds,
      overlayMode,
      hasBlockingHighlight,
      blockingPath,
      graphNodeMap,
      dueIds,
      frontierIds,
      blindSpotIds,
      directNeighbors,
    ],
  );

  const isAnyFocusActive = Boolean(
    focusId || hasSearchSpotlight || overlayMode !== "none" || selectedEdgeKey,
  );

  const isEdgeHighlighted = React.useCallback(
    (link: GraphLinkDatum): boolean => {
      if (link.key === selectedEdgeKey || link.key === hoveredEdgeKey) return true;
      if (hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(link.key)) return true;
      if (directNeighbors) {
        return (
          directNeighbors.directIncidentEdgeKeys.has(link.key) ||
          (focusId === selectedId && directNeighbors.subgraphEdgeKeys.has(link.key))
        );
      }
      return false;
    },
    [selectedEdgeKey, hoveredEdgeKey, hasBlockingHighlight, blockingPath, directNeighbors, focusId, selectedId],
  );

  const reset3dHomeCamera = React.useCallback(() => {
    const fg = fg3dRef.current;
    if (!fg) return;
    if (graphData.nodes.length === 0) return;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const n of graphData.nodes) {
      const x = n.x ?? 0;
      const y = n.y ?? 0;
      const z = n.z ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(120, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
    const dist = Math.max(220, Math.min(720, span * 1.15));

    if (layered3d && layerInfo.hasHierarchy) {
      // Architectural 3/4 elevation centered on the actual node bounding box
      fg.cameraPosition?.(
        { x: cx + dist * 0.68, y: cy - dist * 0.62, z: cz + dist * 0.44 },
        { x: cx, y: cy, z: cz },
        520,
      );
    } else {
      fg.zoomToFit?.(480, 48);
    }
  }, [graphData.nodes, layered3d, layerInfo.hasHierarchy]);

  const fitView = React.useCallback(() => {
    if (mode === "2d") {
      fg2dRef.current?.zoomToFit?.(320, fitPadding);
    } else {
      fg3dRef.current?.zoomToFit?.(450, 48);
    }
  }, [mode, fitPadding]);

  const focusNode = React.useCallback(
    (id: string) => {
      const node = graphNodeMap.get(id);
      if (!node) return;
      if (mode === "2d") {
        if (typeof node.x === "number" && typeof node.y === "number") {
          fg2dRef.current?.centerAt?.(node.x, node.y, 420);
          const currentZoom = fg2dRef.current?.zoom?.();
          if (typeof currentZoom === "number" && currentZoom < 1.35) {
            fg2dRef.current?.zoom?.(1.55, 420);
          }
        }
      } else {
        const fg = fg3dRef.current;
        if (!fg) return;
        const nx = node.x ?? 0;
        const ny = node.y ?? 0;
        const nz = node.z ?? 0;
        const dist = 135;
        const curCam = fg.camera?.()?.position;
        if (curCam) {
          const dx = curCam.x - nx;
          const dy = curCam.y - ny;
          const dz = curCam.z - nz;
          const len = Math.hypot(dx, dy, dz) || 1;
          fg.cameraPosition?.(
            { x: nx + (dx / len) * dist, y: ny + (dy / len) * dist, z: nz + (dz / len) * dist },
            { x: nx, y: ny, z: nz },
            540,
          );
        } else {
          fg.cameraPosition?.(
            { x: nx + dist * 0.7, y: ny - dist * 0.5, z: nz + dist * 0.5 },
            { x: nx, y: ny, z: nz },
            540,
          );
        }
      }
    },
    [graphNodeMap, mode],
  );

  const unpinAll = React.useCallback(() => {
    const next: GraphLayoutMap = { ...layoutRef.current };
    for (const key of Object.keys(next)) {
      if (next[key]?.pinned) {
        next[key] = { x: next[key].x, y: next[key].y };
      }
    }
    for (const n of graphData.nodes) {
      n.fx = undefined;
      n.fy = undefined;
      n.fz = undefined;
    }
    layoutRef.current = next;
    saveGraphLayout(next);
    setLayoutMap(next);
    fg2dRef.current?.d3ReheatSimulation?.();
  }, [graphData.nodes]);

  const togglePinNode = React.useCallback(
    (id: string): boolean => {
      const node = graphNodeMap.get(id);
      if (!node) return false;
      const currentlyPinned = Boolean(layoutRef.current[id]?.pinned);
      const next: GraphLayoutMap = { ...layoutRef.current };
      if (currentlyPinned) {
        node.fx = undefined;
        node.fy = undefined;
        next[id] = { x: node.x ?? 0, y: node.y ?? 0 };
      } else {
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        node.fx = x;
        node.fy = y;
        next[id] = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, pinned: true };
      }
      layoutRef.current = next;
      saveGraphLayout(next);
      setLayoutMap(next);
      return !currentlyPinned;
    },
    [graphNodeMap],
  );

  const isNodePinned = React.useCallback((id: string) => Boolean(layoutRef.current[id]?.pinned), []);

  React.useImperativeHandle(
    canvasRef,
    () => ({
      fitView,
      focusNode,
      resetCamera: () => (mode === "3d" ? reset3dHomeCamera() : fitView()),
      unpinAll,
      togglePinNode,
      isNodePinned,
    }),
    [fitView, focusNode, mode, reset3dHomeCamera, unpinAll, togglePinNode, isNodePinned],
  );

  // Screen-space projected label overlay for 3D (crisp HiDPI, collision-free, zero React rerenders)
  React.useEffect(() => {
    if (mode !== "3d" || !fg3dReady) return;
    let rafId = 0;
    const vec = new THREE.Vector3();

    const draw3dLabels = () => {
      rafId = window.requestAnimationFrame(draw3dLabels);
      const canvas = overlay3dCanvasRef.current;
      const fg = fg3dRef.current;
      if (!canvas || !fg) return;
      const camera = fg.camera?.();
      if (!camera) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(size.width * dpr);
      const targetH = Math.floor(size.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);

      // Score and sort candidates so highest-priority labels always win space
      const candidates: Array<{ node: GraphNodeDatum; priority: number }> = [];
      for (const n of graphData.nodes) {
        let p = 0;
        if (n.id === hoveredId) p = 1000;
        else if (n.id === selectedId) p = 950;
        else if (blockingPath?.rootBlockerId === n.id) p = 860;
        else if (blockingPath?.pathNodeIds.has(n.id)) p = 800;
        else if (hasSearchSpotlight && searchMatchIds!.has(n.id)) p = 760;
        else if (overlayMode === "blindspots" && blindSpotIds?.has(n.id)) p = 700;
        else if (overlayMode === "frontier" && frontierIds?.has(n.id)) p = 680;
        else if (directNeighbors && directNeighbors.nodeIds.has(n.id)) p = 600 + n.degree;
        else if (n.mastery === "gap") p = 520 + n.degree;
        else if (dueIds?.has(n.id)) p = 460 + n.degree;
        else if (communityInfo.hubIds.has(n.id)) p = 360 + n.degree;
        else if (graphData.nodes.length <= 28) p = 200 + n.degree;
        if (p > 0) candidates.push({ node: n, priority: p });
      }
      candidates.sort((a, b) => b.priority - a.priority);

      const placed: LabelRect[] = [];
      const maxLabels = graphData.nodes.length <= 32 ? 28 : 22;

      for (const { node, priority } of candidates) {
        if (placed.length >= maxLabels && priority < 750) break;
        const nx = node.x ?? 0;
        const ny = node.y ?? 0;
        const nz = node.z ?? 0;
        vec.set(nx, ny, nz).project(camera);
        // Behind camera or outside frustum
        if (vec.z > 1 || vec.z < -1) continue;
        const sx = (vec.x * 0.5 + 0.5) * size.width;
        const sy = (-vec.y * 0.5 + 0.5) * size.height;
        if (sx < -60 || sx > size.width + 60 || sy < -30 || sy > size.height + 30) continue;

        const isFocus = node.id === selectedId || node.id === hoveredId;
        const isPath = Boolean(blockingPath?.pathNodeIds.has(node.id));
        const fontSize = isFocus ? 12 : 11;
        ctx.font = `${isFocus ? 600 : 500} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        const text = node.label.length > 26 && !isFocus ? `${node.label.slice(0, 25)}…` : node.label;
        const tw = ctx.measureText(text).width;
        const padX = 6;
        const padY = 2.5;
        const boxW = tw + padX * 2;
        const boxH = fontSize + padY * 2;
        const rect: LabelRect = {
          x: sx - boxW / 2,
          y: sy + 11,
          w: boxW,
          h: boxH,
          fontSize,
          priority,
        };

        if (priority < 900 && placed.some((p) => rectsOverlap(p, rect, 5))) continue;
        placed.push(rect);

        const emphasized = isNodeEmphasized(node.id);
        const accentColor =
          blockingPath?.blockerIds.has(node.id)
            ? theme.blocker
            : isFocus
              ? theme.brand
              : theme.mastery[node.mastery];

        ctx.save();
        // Subtle leader tick for selected/blocker node so occluded nodes remain anchored
        if (isFocus || isPath) {
          ctx.beginPath();
          ctx.moveTo(sx, sy + 2);
          ctx.lineTo(sx, rect.y);
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 1.25;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }

        drawRoundedPill(ctx, rect.x, rect.y, rect.w, rect.h, 5);
        ctx.fillStyle = theme.labelBg;
        ctx.globalAlpha = emphasized ? 0.9 : 0.48;
        ctx.fill();

        if (isFocus || isPath || (hasSearchSpotlight && searchMatchIds!.has(node.id))) {
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = theme.fg;
        ctx.globalAlpha = emphasized ? 0.96 : 0.56;
        ctx.fillText(text, sx, rect.y + rect.h / 2 + 0.5);
        ctx.restore();
      }
    };

    rafId = window.requestAnimationFrame(draw3dLabels);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    mode,
    fg3dReady,
    size.width,
    size.height,
    graphData.nodes,
    hoveredId,
    selectedId,
    blockingPath,
    hasSearchSpotlight,
    searchMatchIds,
    overlayMode,
    blindSpotIds,
    frontierIds,
    directNeighbors,
    dueIds,
    communityInfo.hubIds,
    isNodeEmphasized,
    theme,
  ]);

  // 2D per-frame semantic zoom & collision-free label placement
  const compute2dFrameLabels = React.useCallback(
    (ctx: CanvasRenderingContext2D, globalScale: number) => {
      const placed = new Map<string, LabelRect>();
      const rects: LabelRect[] = [];
      const measureCache = measureCacheRef.current;

      const tier: "overview" | "neighborhood" | "detail" =
        globalScale < 0.62 ? "overview" : globalScale < 1.32 ? "neighborhood" : "detail";

      const scored: Array<{ node: GraphNodeDatum; priority: number }> = [];
      for (const n of graphData.nodes) {
        if (n.x === undefined || n.y === undefined) continue;
        let p = 0;
        if (n.id === hoveredId) p = 1000;
        else if (n.id === selectedId) p = 950;
        else if (blockingPath?.rootBlockerId === n.id) p = 880;
        else if (blockingPath?.pathNodeIds.has(n.id)) p = 820;
        else if (hasSearchSpotlight && searchMatchIds!.has(n.id)) p = 780;
        else if (overlayMode === "blindspots" && blindSpotIds?.has(n.id)) p = 720;
        else if (overlayMode === "frontier" && frontierIds?.has(n.id)) p = 700;
        else if (directNeighbors && directNeighbors.nodeIds.has(n.id)) p = 640 + n.degree;
        else if (n.mastery === "gap") p = 520 + n.degree;
        else if (dueIds?.has(n.id)) p = 460 + n.degree;
        else if (communityInfo.hubIds.has(n.id)) p = 380 + n.degree;
        else if (tier !== "overview" || graphData.nodes.length <= 24) p = 150 + n.degree;

        if (p > 0) scored.push({ node: n, priority: p });
      }
      scored.sort((a, b) => b.priority - a.priority);

      const maxBudget = tier === "overview" ? 26 : tier === "neighborhood" ? 65 : 140;
      const safeScale = Math.max(0.24, globalScale);

      for (const { node, priority } of scored) {
        if (rects.length >= maxBudget && priority < 760) break;
        const isFocus = node.id === selectedId || node.id === hoveredId;
        const screenPx = isFocus ? 12.5 : tier === "overview" ? 11.5 : 11;
        // Maintain crisp readable screen-space text (~11-12px) even when zoomed out
        const fontSize = Math.min(28, screenPx / safeScale);
        const weight = isFocus ? 600 : 500;
        const cacheKey = `${weight}:${node.label}`;
        let baseWidth = measureCache.get(cacheKey);
        if (baseWidth === undefined) {
          ctx.font = `${weight} 12px ui-sans-serif, system-ui, sans-serif`;
          baseWidth = ctx.measureText(node.label).width;
          if (measureCache.size > 4000) measureCache.clear();
          measureCache.set(cacheKey, baseWidth);
        }
        const textW = baseWidth * (fontSize / 12);
        const radius = Math.sqrt(node.val) * 2.85;
        const padX = 5 / safeScale;
        const padY = 2.2 / safeScale;
        const boxW = textW + padX * 2;
        const boxH = fontSize + padY * 2;
        const x = (node.x ?? 0) - boxW / 2;
        const y = (node.y ?? 0) + radius + 4.5 / safeScale - padY;

        const rect: LabelRect = { x, y, w: boxW, h: boxH, fontSize, priority };
        const collisionPad = 4 / safeScale;
        if (priority < 920 && rects.some((r) => rectsOverlap(r, rect, collisionPad))) {
          continue;
        }
        rects.push(rect);
        placed.set(node.id, rect);
      }

      placedLabelsRef.current = placed;
    },
    [
      graphData.nodes,
      hoveredId,
      selectedId,
      blockingPath,
      hasSearchSpotlight,
      searchMatchIds,
      overlayMode,
      blindSpotIds,
      frontierIds,
      directNeighbors,
      dueIds,
      communityInfo.hubIds,
    ],
  );

  const handleNodeClick2dOr3d = React.useCallback(
    (rawNode: object) => {
      const node = rawNode as GraphNodeDatum;
      const id = String(node.id || "");
      if (!id) return;
      onSelectEdge?.(null);
      onSelectNode(id);
      if (mode === "3d") {
        focusNode(id);
      }
    },
    [onSelectEdge, onSelectNode, mode, focusNode],
  );

  const handleLinkClick = React.useCallback(
    (rawLink: object) => {
      const l = rawLink as GraphLinkDatum;
      const full = edgeByKey.get(l.key) ?? null;
      if (full) onSelectEdge?.(full);
    },
    [edgeByKey, onSelectEdge],
  );

  const linkColorFn = React.useCallback(
    (rawLink: object): string => {
      const l = rawLink as GraphLinkDatum;
      if (hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(l.key)) {
        return theme.blocker;
      }
      if (isEdgeHighlighted(l)) {
        return theme.edgeActive;
      }
      if (isAnyFocusActive) {
        return theme.edgeMuted;
      }
      if (l.relation === "prerequisite") return theme.edgePrereq;
      if (l.relation === "contrasts_with") return theme.edgeContrast;
      return theme.edge;
    },
    [hasBlockingHighlight, blockingPath, isEdgeHighlighted, isAnyFocusActive, theme],
  );

  const linkWidthFn = React.useCallback(
    (rawLink: object): number => {
      const l = rawLink as GraphLinkDatum;
      const weightBoost = Math.min(1.2, Math.max(0, (l.weight - 1) * 0.3));
      if (hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(l.key)) return 2.6;
      if (isEdgeHighlighted(l)) return 2.1 + weightBoost * 0.4;
      if (l.relation === "prerequisite") return 1.35 + weightBoost;
      if (l.relation === "part_of") return 1.15;
      return 0.95 + weightBoost * 0.5;
    },
    [hasBlockingHighlight, blockingPath, isEdgeHighlighted],
  );

  const linkArrowLenFn = React.useCallback((rawLink: object): number => {
    const l = rawLink as GraphLinkDatum;
    if (l.relation === "prerequisite") return mode === "3d" ? 3.8 : 5;
    if (l.relation === "part_of") return mode === "3d" ? 2.6 : 3.4;
    return 0; // Undirected relations (`relates_to`, `contrasts_with`) have no arrows
  }, [mode]);

  const linkDashFn = React.useCallback((rawLink: object): number[] | null => {
    const l = rawLink as GraphLinkDatum;
    if (l.relation === "contrasts_with") return [4, 3];
    return null;
  }, []);

  const linkParticlesFn = React.useCallback(
    (rawLink: object): number => {
      const l = rawLink as GraphLinkDatum;
      if (hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(l.key)) return 3;
      if (l.relation === "prerequisite" && isEdgeHighlighted(l) && selectedId) return 2;
      return 0;
    },
    [hasBlockingHighlight, blockingPath, isEdgeHighlighted, selectedId],
  );

  // Use built-in Three.js instancing automatically for large 3D graphs (>250 nodes)
  const useInstanced3d = graphData.nodes.length > 250;

  const nodeThreeObjectFn = React.useCallback(
    (rawNode: object): THREE.Object3D => {
      const node = rawNode as GraphNodeDatum;
      const cache = getThreeCache();
      const group = new THREE.Group();
      const r = Math.cbrt(node.val) * 3.4;
      const isSelected = node.id === selectedId;
      const isDue = Boolean(dueIds?.has(node.id));
      const isFrontier = overlayMode === "frontier" && Boolean(frontierIds?.has(node.id));
      const isBlocker = Boolean(blockingPath?.blockerIds.has(node.id));
      const isGap = node.mastery === "gap";

      if (isGap) {
        const oct = new THREE.Mesh(
          cache.gapGeo,
          getCachedMaterial("gap", theme.mastery.gap, isSelected ? 0.55 : 0.35, 0.94),
        );
        oct.scale.setScalar(r);
        group.add(oct);
      }

      if (isSelected || isBlocker || isFrontier) {
        const ringColor = isBlocker ? theme.blocker : isSelected ? theme.brand : theme.frontier;
        const ring = new THREE.Mesh(
          cache.ringGeo,
          getCachedMaterial("ring", ringColor, 0.5, 0.92),
        );
        ring.scale.setScalar(r);
        group.add(ring);
      }

      if (isDue) {
        const dueRing = new THREE.Mesh(
          cache.dueRingGeo,
          getCachedMaterial("due", theme.due, 0.4, 0.8),
        );
        dueRing.scale.setScalar(r);
        dueRing.rotation.x = Math.PI / 2.4;
        group.add(dueRing);
      }

      return group;
    },
    [getThreeCache, getCachedMaterial, selectedId, dueIds, overlayMode, frontierIds, blockingPath, theme],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-canvas select-none"
    >
      {mode === "2d" ? (
        <ForceGraph2D
          ref={attachFg2d as never}
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          cooldownTicks={100}
          d3VelocityDecay={0.36}
          minZoom={0.18}
          maxZoom={8}
          onRenderFramePre={(ctx, globalScale) => {
            compute2dFrameLabels(ctx, globalScale);
          }}
          onEngineStop={() => {
            persistCurrentPositions();
            if (!hasFitted2dRef.current) {
              hasFitted2dRef.current = true;
              fg2dRef.current?.zoomToFit?.(240, fitPadding);
            }
          }}
          onNodeClick={handleNodeClick2dOr3d}
          onNodeHover={(raw) => setHoveredId(raw ? String((raw as GraphNodeDatum).id || "") : null)}
          onNodeDragEnd={(rawNode) => {
            const n = rawNode as GraphNodeDatum;
            if (typeof n.x === "number" && typeof n.y === "number") {
              n.fx = n.x;
              n.fy = n.y;
              const nextLayout: GraphLayoutMap = {
                ...layoutRef.current,
                [n.id]: {
                  x: Math.round(n.x * 10) / 10,
                  y: Math.round(n.y * 10) / 10,
                  pinned: true,
                },
              };
              layoutRef.current = nextLayout;
              saveGraphLayout(nextLayout);
              setLayoutMap(nextLayout);
            }
          }}
          onLinkClick={handleLinkClick}
          onLinkHover={(raw) => setHoveredEdgeKey(raw ? (raw as GraphLinkDatum).key : null)}
          linkHoverPrecision={6}
          onBackgroundClick={() => {
            onSelectNode(null);
            onSelectEdge?.(null);
          }}
          linkCurvature={(rawLink) => (rawLink as GraphLinkDatum).curvature}
          linkColor={linkColorFn}
          linkWidth={linkWidthFn}
          linkLineDash={linkDashFn}
          linkDirectionalArrowLength={linkArrowLenFn}
          linkDirectionalArrowRelPos={0.92}
          linkDirectionalParticles={linkParticlesFn}
          linkDirectionalParticleWidth={2.6}
          linkDirectionalParticleSpeed={0.006}
          linkDirectionalParticleColor={(rawLink) => {
            const l = rawLink as GraphLinkDatum;
            return hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(l.key)
              ? theme.blocker
              : theme.brand;
          }}
          linkCanvasObjectMode={() => "after"}
          linkCanvasObject={(rawLink, ctx, globalScale) => {
            const l = rawLink as GraphLinkDatum;
            const highlighted = isEdgeHighlighted(l);
            if (!highlighted && globalScale < 1.5) return;
            if (globalScale < 0.55 && l.key !== selectedEdgeKey && l.key !== hoveredEdgeKey) return;
            const src = typeof l.source === "object" ? l.source : null;
            const dst = typeof l.target === "object" ? l.target : null;
            if (!src || !dst || src.x === undefined || dst.x === undefined) return;
            const distPx = Math.hypot((dst.x ?? 0) - src.x, (dst.y ?? 0) - (src.y ?? 0)) * globalScale;
            if (distPx < 56) return;
            const tag = RELATION_SHORT[l.relation];
            if (!tag) return;
            const mx = (src.x + (dst.x ?? 0)) / 2;
            const my = ((src.y ?? 0) + (dst.y ?? 0)) / 2;
            const safeScale = Math.max(0.35, globalScale);
            const tagFontSize = Math.min(10.5, 9.5 / safeScale);
            ctx.save();
            ctx.font = `500 ${tagFontSize}px ui-monospace, monospace`;
            const textW = ctx.measureText(tag).width;
            const padX = 4 / safeScale;
            const padY = 2 / safeScale;
            const boxW = textW + padX * 2;
            const boxH = tagFontSize + padY * 2;
            drawRoundedPill(ctx, mx - boxW / 2, my - boxH / 2, boxW, boxH, 3 / safeScale);
            ctx.fillStyle = theme.labelBg;
            ctx.globalAlpha = 0.92;
            ctx.fill();
            if (l.key === selectedEdgeKey || l.key === hoveredEdgeKey) {
              ctx.strokeStyle = theme.brand;
              ctx.lineWidth = 1 / safeScale;
              ctx.stroke();
            }
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = theme.fg;
            ctx.globalAlpha = 0.85;
            ctx.fillText(tag, mx, my);
            ctx.restore();
          }}
          nodeCanvasObject={(rawNode, ctx, globalScale) => {
            const node = rawNode as GraphNodeDatum;
            const x = node.x ?? 0;
            const y = node.y ?? 0;
            const safeScale = Math.max(0.24, globalScale);
            const radius = Math.sqrt(node.val) * 2.85;
            const emphasized = isNodeEmphasized(node.id);
            const isDimmed = isAnyFocusActive && !emphasized;
            const isSelected = node.id === selectedId;
            const isHovered = node.id === hoveredId;
            const isDue = Boolean(dueIds?.has(node.id));
            const isFrontier = Boolean(frontierIds?.has(node.id));
            const isBlindSpot = Boolean(blindSpotIds?.has(node.id));
            const isBlocker = Boolean(blockingPath?.blockerIds.has(node.id));
            const isSearchMatch = Boolean(hasSearchSpotlight && searchMatchIds!.has(node.id));
            const isPinned = Boolean(layoutRef.current[node.id]?.pinned);

            const ringColor = theme.mastery[node.mastery] ?? theme.mastery.introduced;
            const ringAlpha = MASTERY_RING_ALPHA[node.mastery] ?? 0.68;
            const ringWidth = MASTERY_RING_WIDTH[node.mastery] ?? 1.5;
            const nodeAlpha = isDimmed ? 0.24 : ringAlpha;

            ctx.save();

            // Soft focus / search / frontier halo
            if (isSelected || isHovered || isSearchMatch || isBlocker || (overlayMode === "frontier" && isFrontier)) {
              ctx.beginPath();
              ctx.arc(x, y, radius + 7.5 / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = theme.isDark ? 0.18 : 0.15;
              ctx.fillStyle = isBlocker
                ? theme.blocker
                : isSelected || isSearchMatch
                  ? theme.brand
                  : overlayMode === "frontier" && isFrontier
                    ? theme.frontier
                    : ringColor;
              ctx.fill();
            }

            // Outer node body: diamond silhouette for `gap` nodes (color-blind redundant signal), circle for others
            if (node.mastery === "gap") {
              const dr = radius * 1.16;
              ctx.beginPath();
              ctx.moveTo(x, y - dr);
              ctx.lineTo(x + dr, y);
              ctx.lineTo(x, y + dr);
              ctx.lineTo(x - dr, y);
              ctx.closePath();
            } else {
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            }
            ctx.globalAlpha = isDimmed ? 0.08 : theme.isDark ? 0.24 : 0.18;
            ctx.fillStyle = ringColor;
            ctx.fill();

            ctx.globalAlpha = nodeAlpha;
            ctx.lineWidth = ringWidth / safeScale;
            ctx.strokeStyle = ringColor;
            ctx.stroke();

            // Core dot (or crisp exclamation pip for gap / blind-spot nodes)
            ctx.beginPath();
            ctx.arc(x, y, Math.max(1.8 / safeScale, radius * 0.34), 0, 2 * Math.PI, false);
            ctx.globalAlpha = isDimmed ? 0.22 : 0.94;
            ctx.fillStyle = ringColor;
            ctx.fill();

            // Dashed halo for spaced-repetition due concepts
            if (isDue) {
              ctx.save();
              ctx.beginPath();
              ctx.setLineDash([3 / safeScale, 2.5 / safeScale]);
              ctx.arc(x, y, radius + 3.6 / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = isDimmed ? 0.22 : 0.92;
              ctx.lineWidth = 1.35 / safeScale;
              ctx.strokeStyle = theme.due;
              ctx.stroke();
              ctx.restore();
            }

            // Subtle emerald outer beacon for Knowledge Frontier concepts
            if (isFrontier && !isDimmed && (overlayMode === "frontier" || overlayMode === "none")) {
              ctx.beginPath();
              ctx.arc(x, y, radius + (isDue ? 6 : 3.4) / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = overlayMode === "frontier" ? 0.9 : 0.42;
              ctx.lineWidth = (overlayMode === "frontier" ? 1.6 : 1.0) / safeScale;
              ctx.strokeStyle = theme.frontier;
              ctx.stroke();
            }

            // Overconfident blind-spot badge pip
            if (isBlindSpot && !isDimmed) {
              const bx = x + radius * 0.78;
              const by = y - radius * 0.78;
              ctx.beginPath();
              ctx.arc(bx, by, 3 / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = 0.95;
              ctx.fillStyle = theme.blocker;
              ctx.fill();
            }

            // Pinned anchor dot (top-left)
            if (isPinned && !isDimmed) {
              ctx.beginPath();
              ctx.arc(x - radius * 0.78, y - radius * 0.78, 2.2 / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = 0.82;
              ctx.fillStyle = theme.brand;
              ctx.fill();
            }

            // Crisp selection / hover / search ring
            if (isSelected || isHovered || isSearchMatch || isBlocker) {
              ctx.beginPath();
              ctx.arc(x, y, radius + 5.2 / safeScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = 0.95;
              ctx.lineWidth = (isSelected || isBlocker ? 1.7 : 1.3) / safeScale;
              ctx.strokeStyle = isBlocker
                ? theme.blocker
                : isSelected || isSearchMatch
                  ? theme.brand
                  : theme.fg;
              ctx.stroke();
            }

            // Draw label ONLY if it passed this frame's semantic-zoom & collision filter
            const labelRect = placedLabelsRef.current.get(node.id);
            if (labelRect) {
              drawRoundedPill(
                ctx,
                labelRect.x,
                labelRect.y,
                labelRect.w,
                labelRect.h,
                3.5 / safeScale,
              );
              ctx.globalAlpha = isDimmed ? 0.35 : 0.88;
              ctx.fillStyle = theme.labelBg;
              ctx.fill();

              if (isSelected || isSearchMatch || isBlocker) {
                ctx.globalAlpha = 0.7;
                ctx.lineWidth = 0.9 / safeScale;
                ctx.strokeStyle = isBlocker ? theme.blocker : theme.brand;
                ctx.stroke();
              }

              ctx.font = `${isSelected || isHovered ? 600 : 500} ${labelRect.fontSize}px ui-sans-serif, system-ui, sans-serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.globalAlpha = isDimmed ? 0.35 : 0.96;
              ctx.fillStyle = theme.fg;
              ctx.fillText(node.label, x, labelRect.y + labelRect.h / 2);
            }

            ctx.restore();
          }}
          nodePointerAreaPaint={(rawNode, color, ctx) => {
            const node = rawNode as GraphNodeDatum;
            const x = node.x ?? 0;
            const y = node.y ?? 0;
            const radius = Math.sqrt(node.val) * 2.85 + 5;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            ctx.fill();
            // Match pointer hitbox to the actual rendered label rect when visible
            const rect = placedLabelsRef.current.get(node.id);
            if (rect) {
              ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
            }
          }}
        />
      ) : (
        <WebGLErrorBoundary onFallback2d={onRequest2dFallback}>
          <ForceGraph3D
            ref={attachFg3d as never}
            width={size.width}
            height={size.height}
            graphData={graphData}
            backgroundColor={theme.bg}
            controlType="orbit"
            showNavInfo={false}
            nodeResolution={18}
            nodeOpacity={0.94}
            optimizeNodeRendering={useInstanced3d}
            optimizeLinkRendering={graphData.links.length > 450}
            cooldownTicks={110}
            d3VelocityDecay={0.34}
            onEngineStop={() => {
              if (!hasFitted3dRef.current) {
                hasFitted3dRef.current = true;
                reset3dHomeCamera();
              }
            }}
            nodeLabel={(rawNode) => {
              const node = rawNode as GraphNodeDatum;
              const tags: string[] = [node.mastery];
              if (dueIds?.has(node.id)) tags.push("due");
              if (frontierIds?.has(node.id)) tags.push("frontier");
              if (layered3d && layerInfo.hasHierarchy) tags.push(`L${node.layer + 1}`);
              return `${node.label} (${tags.join(" · ")})`;
            }}
            nodeColor={(rawNode) => {
              const node = rawNode as GraphNodeDatum;
              if (isAnyFocusActive && !isNodeEmphasized(node.id)) {
                return theme.isDark ? "#272c36" : "#cbd5e1";
              }
              if (blockingPath?.blockerIds.has(node.id)) return theme.blocker;
              if (node.id === selectedId) return theme.brand;
              return theme.mastery[node.mastery] ?? theme.mastery.introduced;
            }}
            nodeVal={(rawNode) => (rawNode as GraphNodeDatum).val}
            nodeThreeObjectExtend={!useInstanced3d}
            nodeThreeObject={useInstanced3d ? undefined : nodeThreeObjectFn}
            linkColor={linkColorFn}
            linkOpacity={0.78}
            linkWidth={(rawLink) => {
              const l = rawLink as GraphLinkDatum;
              if (hasBlockingHighlight && blockingPath!.pathEdgeKeys.has(l.key)) return 1.8;
              if (isEdgeHighlighted(l)) return 1.3;
              return l.relation === "prerequisite" ? 0.75 : 0.4;
            }}
            linkCurvature={(rawLink) => (rawLink as GraphLinkDatum).curvature}
            linkDirectionalArrowLength={linkArrowLenFn}
            linkDirectionalArrowRelPos={0.92}
            linkDirectionalParticles={linkParticlesFn}
            linkDirectionalParticleWidth={2.2}
            linkDirectionalParticleSpeed={0.006}
            onNodeClick={handleNodeClick2dOr3d}
            onNodeHover={(raw) => setHoveredId(raw ? String((raw as GraphNodeDatum).id || "") : null)}
            onLinkClick={handleLinkClick}
            onBackgroundClick={() => {
              onSelectNode(null);
              onSelectEdge?.(null);
            }}
          />
          <canvas
            ref={overlay3dCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        </WebGLErrorBoundary>
      )}

      {/* Subtle top-left semantic context badge */}
      {mode === "3d" && (
        <div className="pointer-events-auto absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-lg border border-line bg-panel/85 px-2.5 py-1 text-[11px] text-dim backdrop-blur-xs">
          <button
            type="button"
            aria-pressed={layered3d}
            disabled={!layerInfo.hasHierarchy}
            onClick={() => {
              hasFitted3dRef.current = false;
              setLayered3d((v) => !v);
              setLayout3dRev((r) => r + 1);
            }}
            title={
              layerInfo.hasHierarchy
                ? "Toggle prerequisite depth along the Z-axis (foundations → advanced)"
                : "Add prerequisite edges to unlock layered Z-depth"
            }
            className={cn(
              "inline-flex items-center gap-1.5 font-medium transition-colors disabled:opacity-50",
              layered3d && layerInfo.hasHierarchy ? "text-ink" : "text-dim hover:text-ink",
            )}
          >
            <Layers className="h-3 w-3 text-brand" aria-hidden />
            <span>
              {layered3d && layerInfo.hasHierarchy
                ? `Z-depth: ${layerInfo.maxLayer + 1} prereq layers`
                : "Free 3D force"}
            </span>
          </button>
          {layerInfo.cycleNodeIds.size > 0 && (
            <span
              className="rounded bg-danger/15 px-1.5 py-px text-[10px] font-medium text-danger"
              title="Circular prerequisite edges detected and grouped on the same stratum"
            >
              {layerInfo.cycleNodeIds.size} in cycle
            </span>
          )}
        </div>
      )}

      {/* Compact edge grammar legend (bottom-left) */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 hidden items-center gap-2.5 rounded-lg border border-line/80 bg-panel/80 px-2.5 py-1 text-[10px] text-dim backdrop-blur-xs sm:flex">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-px w-3 bg-ink/70" />
          <span>prereq →</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-px w-3 border-t border-dashed border-danger/80" />
          <span>contrasts</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rotate-45 border border-danger bg-danger/25" />
          <span>gap</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-brand" />
          <span>due</span>
        </span>
      </div>

      {/* Floating camera & layout controls (bottom-right) */}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border border-line bg-panel/90 p-1 shadow-sm backdrop-blur-xs">
        {mode === "2d" && (
          <>
            <button
              type="button"
              onClick={() => {
                const cur = fg2dRef.current?.zoom?.();
                if (typeof cur === "number") fg2dRef.current?.zoom?.(Math.min(8, cur * 1.35), 200);
              }}
              aria-label="Zoom in"
              title="Zoom in"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => {
                const cur = fg2dRef.current?.zoom?.();
                if (typeof cur === "number") fg2dRef.current?.zoom?.(Math.max(0.2, cur / 1.35), 200);
              }}
              aria-label="Zoom out"
              title="Zoom out"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden />
            </button>
            {pinnedCount > 0 && (
              <button
                type="button"
                onClick={unpinAll}
                aria-label={`Unpin ${pinnedCount} pinned concepts`}
                title={`Unpin ${pinnedCount} pinned concepts`}
                className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] text-dim transition-colors hover:bg-panel-2 hover:text-ink"
              >
                <PinOff className="h-3 w-3" aria-hidden />
                <span className="tabular-nums">{pinnedCount}</span>
              </button>
            )}
          </>
        )}
        {mode === "3d" && (
          <button
            type="button"
            onClick={reset3dHomeCamera}
            aria-label="Reset 3D camera"
            title="Home camera view"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <button
          type="button"
          onClick={fitView}
          aria-label="Fit graph to view"
          title="Fit graph to view (F)"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden />
        </button>
        {mode === "2d" && (
          <button
            type="button"
            onClick={() => {
              layoutRef.current = {};
              saveGraphLayout({});
              for (const n of graphData.nodes) {
                n.fx = undefined;
                n.fy = undefined;
              }
              hasFitted2dRef.current = false;
              setLayoutMap({});
              fg2dRef.current?.d3ReheatSimulation?.();
            }}
            aria-label="Reset layout"
            title="Reset node layout"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-dim transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
