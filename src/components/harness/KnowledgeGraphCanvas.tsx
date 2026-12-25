"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Maximize2 } from "lucide-react";
import {
  MASTERY_COLORS,
  MASTERY_COLORS_LIGHT,
  type ConceptEdge,
  type ConceptNode,
  type MasteryLevel,
} from "@/lib/knowledge-graph";

export { MASTERY_COLORS };

const MASTERY_RING_ALPHA: Record<MasteryLevel, number> = {
  mastered: 1,
  practiced: 0.82,
  introduced: 0.62,
  gap: 0.85,
};

const MASTERY_RING_WIDTH: Record<MasteryLevel, number> = {
  mastered: 2.3,
  practiced: 1.9,
  introduced: 1.5,
  gap: 2.1,
};

const RELATION_SHORT: Record<string, string> = {
  prerequisite: "prereq",
  part_of: "part of",
  contrasts_with: "contrasts",
  relates_to: "relates",
};

const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), { ssr: false });
const ForceGraph3D = dynamic(() => import("react-force-graph-3d"), { ssr: false });

interface GraphNodeDatum {
  id: string;
  label: string;
  mastery: MasteryLevel;
  val: number;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
}

interface GraphLinkDatum {
  source: string | GraphNodeDatum;
  target: string | GraphNodeDatum;
  relation: string;
  weight: number;
}

interface ForceGraph2DHandle {
  zoomToFit?: (ms?: number, px?: number) => void;
  d3Force?: (name: string, force?: unknown) => {
    strength?: (value: number) => unknown;
    distance?: (value: number) => unknown;
  } | undefined;
  d3ReheatSimulation?: () => void;
}

function createLabelSpreadForce(minRowGap = 44) {
  let simNodes: GraphNodeDatum[] = [];
  const force = (alpha: number) => {
    const strength = Math.min(0.85, alpha * 0.95);
    for (let i = 0; i < simNodes.length; i++) {
      const a = simNodes[i];
      const ax = a.x ?? 0;
      const ay = a.y ?? 0;
      const halfWa = Math.max(38, a.label.length * 3.8 + 16);
      for (let j = i + 1; j < simNodes.length; j++) {
        const b = simNodes[j];
        const bx = b.x ?? 0;
        const by = b.y ?? 0;
        const halfWb = Math.max(38, b.label.length * 3.8 + 16);
        const dx = bx - ax || ((i + j) % 2 === 0 ? 0.6 : -0.6);
        const dy = by - ay || (i % 2 === 0 ? 0.6 : -0.6);
        const minX = halfWa + halfWb;
        const minY = minRowGap;
        if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
          const overlapX = (minX - Math.abs(dx)) * 0.5 * strength;
          const overlapY = (minY - Math.abs(dy)) * 0.5 * strength;
          if (overlapX / minX < overlapY / minY) {
            const push = dx >= 0 ? overlapX : -overlapX;
            a.x = ax - push;
            b.x = bx + push;
          } else {
            const push = dy >= 0 ? overlapY : -overlapY;
            a.y = ay - push;
            b.y = by + push;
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

export function KnowledgeGraphCanvas({
  nodes,
  edges,
  mode,
  selectedId,
  dueIds,
  onSelectNode,
}: {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  mode: "2d" | "3d";
  selectedId: string | null;
  dueIds?: Set<string>;
  onSelectNode: (id: string) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const fg2dRef = React.useRef<ForceGraph2DHandle | null>(null);
  const hasFittedRef = React.useRef(false);
  const [fg2dReady, setFg2dReady] = React.useState(false);
  const [size, setSize] = React.useState({ width: 640, height: 480 });
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [labelColor, setLabelColor] = React.useState("#94a3b8");
  const [canvasBg, setCanvasBg] = React.useState("#0b0d10");
  const [brandColor, setBrandColor] = React.useState("#537008");
  const [isDarkTheme, setIsDarkTheme] = React.useState(false);

  const attachFg2d = React.useCallback((instance: ForceGraph2DHandle | null) => {
    fg2dRef.current = instance;
    setFg2dReady(Boolean(instance));
  }, []);

  React.useEffect(() => {
    const readColor = () => {
      const el = containerRef.current;
      if (!el) return;
      const styles = getComputedStyle(el);
      const color = styles.getPropertyValue("--fg").trim();
      const bg = styles.getPropertyValue("--bg").trim();
      const brand = styles.getPropertyValue("--brand").trim();
      if (color) setLabelColor(color);
      if (bg) setCanvasBg(bg);
      if (brand) setBrandColor(brand);
      setIsDarkTheme(document.documentElement.classList.contains("dark"));
    };
    readColor();
    const observer = new MutationObserver(readColor);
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

  const graphData = React.useMemo(() => {
    const degree = new Map<string, number>();
    const validLinks: GraphLinkDatum[] = [];
    for (const e of edges) {
      if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
      validLinks.push({
        source: e.source,
        target: e.target,
        relation: e.relation,
        weight: e.weight,
      });
    }
    const goldenAngle = 2.399963229728653;
    const graphNodes: GraphNodeDatum[] = nodes.map((n, index) => {
      const r = 42 * Math.sqrt(index + 1);
      const angle = index * goldenAngle;
      return {
        id: n.id,
        label: n.label,
        mastery: n.mastery,
        val: Math.max(2.5, Math.min(9, 2.5 + (degree.get(n.id) ?? 0) + n.evidence.length * 0.75)),
        x: Math.cos(angle) * r * 1.35,
        y: Math.sin(angle) * r,
      };
    });
    return { nodes: graphNodes, links: validLinks };
  }, [nodes, edges, nodeIds]);

  React.useEffect(() => {
    hasFittedRef.current = false;
    const fg = fg2dRef.current;
    if (mode !== "2d" || !fg) return;
    fg.d3Force?.("charge")?.strength?.(-260);
    fg.d3Force?.("link")?.distance?.(88);
    fg.d3Force?.("label-spread", createLabelSpreadForce(46));
    fg.d3ReheatSimulation?.();
  }, [graphData, mode, fg2dReady]);

  const focusId = hoveredId ?? selectedId;
  const isHoverSpotlight = Boolean(hoveredId);

  const neighbors = React.useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    for (const e of edges) {
      if (e.source === focusId) set.add(e.target);
      if (e.target === focusId) set.add(e.source);
    }
    return set;
  }, [focusId, edges]);

  const fitPadding = React.useMemo(() => {
    let maxLen = 12;
    for (const n of nodes) {
      if (n.label.length > maxLen) maxLen = n.label.length;
    }
    return Math.min(180, Math.max(115, Math.round(maxLen * 3.8 + 48)));
  }, [nodes]);

  const activeLinkColor = isDarkTheme ? "rgba(214, 178, 112, 0.88)" : brandColor;
  const idleLinkColor = isDarkTheme ? "rgba(148, 163, 184, 0.34)" : "rgba(71, 85, 105, 0.46)";
  const mutedLinkColor = isDarkTheme ? "rgba(148, 163, 184, 0.22)" : "rgba(71, 85, 105, 0.28)";

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-canvas"
      style={
        mode === "2d"
          ? {
              backgroundImage: isDarkTheme
                ? "radial-gradient(circle, rgba(255,255,255,0.065) 1px, transparent 1px)"
                : "radial-gradient(circle, rgba(15,23,42,0.075) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
            }
          : undefined
      }
    >
      {mode === "2d" ? (
        <>
          <ForceGraph2D
            ref={attachFg2d as never}
            width={size.width}
            height={size.height}
            graphData={graphData}
            backgroundColor="rgba(0,0,0,0)"
            cooldownTicks={120}
            d3VelocityDecay={0.34}
            onEngineStop={() => {
              if (!hasFittedRef.current) {
                hasFittedRef.current = true;
                fg2dRef.current?.zoomToFit?.(220, fitPadding);
              }
            }}
            onNodeClick={(node) => {
              const id = String((node as GraphNodeDatum).id || "");
              if (id) onSelectNode(id);
            }}
            onNodeHover={(node) => {
              setHoveredId(node ? String((node as GraphNodeDatum).id || "") : null);
            }}
            linkCurvature={0.12}
            linkColor={(link) => {
              const l = link as GraphLinkDatum;
              const s = typeof l.source === "object" ? l.source.id : String(l.source);
              const t = typeof l.target === "object" ? l.target.id : String(l.target);
              if (!neighbors) return idleLinkColor;
              return neighbors.has(s) && neighbors.has(t) ? activeLinkColor : mutedLinkColor;
            }}
            linkWidth={(link) => {
              const l = link as GraphLinkDatum;
              const s = typeof l.source === "object" ? l.source.id : String(l.source);
              const t = typeof l.target === "object" ? l.target.id : String(l.target);
              return neighbors && neighbors.has(s) && neighbors.has(t) ? 2 : 1.1;
            }}
            linkDirectionalArrowLength={4.5}
            linkDirectionalArrowRelPos={0.94}
            linkCanvasObjectMode={() => "after"}
            linkCanvasObject={(rawLink, ctx, globalScale) => {
              if (!focusId || globalScale < 0.55) return;
              const l = rawLink as GraphLinkDatum;
              const src = typeof l.source === "object" ? l.source : null;
              const dst = typeof l.target === "object" ? l.target : null;
              if (!src || !dst || src.x === undefined || dst.x === undefined) return;
              if (src.id !== focusId && dst.id !== focusId) return;
              const tag = RELATION_SHORT[l.relation];
              if (!tag) return;
              const distPx = Math.hypot((dst.x ?? 0) - src.x, (dst.y ?? 0) - (src.y ?? 0)) * globalScale;
              if (distPx < 64) return;
              const mx = (src.x + (dst.x ?? 0)) / 2;
              const my = ((src.y ?? 0) + (dst.y ?? 0)) / 2;
              const tagFontSize = Math.max(2.2, Math.min(10.5, 9.5 / globalScale));
              ctx.save();
              ctx.font = `500 ${tagFontSize}px ui-monospace, monospace`;
              const textW = ctx.measureText(tag).width;
              const padX = 4 / globalScale;
              const padY = 2 / globalScale;
              const boxW = textW + padX * 2;
              const boxH = tagFontSize + padY * 2;
              drawRoundedPill(ctx, mx - boxW / 2, my - boxH / 2, boxW, boxH, 3 / globalScale);
              ctx.fillStyle = canvasBg;
              ctx.globalAlpha = 0.88;
              ctx.fill();
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillStyle = labelColor;
              ctx.globalAlpha = 0.78;
              ctx.fillText(tag, mx, my);
              ctx.restore();
            }}
            nodeCanvasObject={(rawNode, ctx, globalScale) => {
              const node = rawNode as GraphNodeDatum;
              const x = node.x ?? 0;
              const y = node.y ?? 0;
              const radius = Math.sqrt(node.val) * 2.7;
              const isDimmed = Boolean(neighbors && !neighbors.has(node.id));
              const isSelected = node.id === selectedId;
              const isDue = Boolean(dueIds?.has(node.id));
              const masteryPalette = isDarkTheme ? MASTERY_COLORS : MASTERY_COLORS_LIGHT;
              const ringColor = masteryPalette[node.mastery] ?? masteryPalette.introduced;
              const ringAlpha = MASTERY_RING_ALPHA[node.mastery] ?? 0.62;
              const ringWidth = MASTERY_RING_WIDTH[node.mastery] ?? 1.5;
              const nodeAlpha = isDimmed ? (isHoverSpotlight ? 0.28 : 0.48) : ringAlpha;

              ctx.save();

              // Soft outer selection aura
              if (isSelected || node.id === hoveredId) {
                ctx.beginPath();
                ctx.arc(x, y, radius + 6.5 / globalScale, 0, 2 * Math.PI, false);
                ctx.globalAlpha = isDarkTheme ? 0.16 : 0.14;
                ctx.fillStyle = isSelected ? brandColor : ringColor;
                ctx.fill();
              }

              // Soft mastery-tinted fill
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
              ctx.globalAlpha = isDimmed ? (isHoverSpotlight ? 0.08 : 0.12) : isDarkTheme ? 0.22 : 0.18;
              ctx.fillStyle = ringColor;
              ctx.fill();

              // Crisp mastery outer ring
              ctx.globalAlpha = nodeAlpha;
              ctx.lineWidth = ringWidth / globalScale;
              ctx.strokeStyle = ringColor;
              ctx.stroke();

              // Solid mastery center dot
              ctx.beginPath();
              ctx.arc(x, y, Math.max(1.8 / globalScale, radius * 0.34), 0, 2 * Math.PI, false);
              ctx.globalAlpha = isDimmed ? (isHoverSpotlight ? 0.25 : 0.45) : 0.92;
              ctx.fillStyle = ringColor;
              ctx.fill();

              // Dashed amber halo for concepts due for spaced-repetition review.
              if (isDue) {
                ctx.save();
                ctx.beginPath();
                ctx.setLineDash([2.8 / globalScale, 2.4 / globalScale]);
                ctx.arc(x, y, radius + 3.6 / globalScale, 0, 2 * Math.PI, false);
                ctx.globalAlpha = isDimmed ? 0.38 : 0.9;
                ctx.lineWidth = 1.35 / globalScale;
                ctx.strokeStyle = isDarkTheme ? "#e5a94c" : "#b4690e";
                ctx.stroke();
                ctx.restore();
              }

              if (isSelected || node.id === hoveredId) {
                ctx.beginPath();
                ctx.arc(x, y, radius + 5.2 / globalScale, 0, 2 * Math.PI, false);
                ctx.globalAlpha = 0.92;
                ctx.lineWidth = 1.4 / globalScale;
                ctx.strokeStyle = isSelected ? brandColor : "#94a3b8";
                ctx.stroke();
              }

              const fontSize = Math.max(2.6, Math.min(13, 11.5 / globalScale));
              const labelY = y + radius + 5 / globalScale;
              ctx.font = `${isSelected ? 600 : 500} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
              const textWidth = ctx.measureText(node.label).width;
              const padX = 4.5 / globalScale;
              const padY = 1.8 / globalScale;

              // Subtle canvas-matched pill so links never cut through text
              drawRoundedPill(
                ctx,
                x - textWidth / 2 - padX,
                labelY - padY,
                textWidth + padX * 2,
                fontSize + padY * 2,
                3.5 / globalScale,
              );
              ctx.globalAlpha = isDimmed ? 0.55 : 0.84;
              ctx.fillStyle = canvasBg;
              ctx.fill();

              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              ctx.globalAlpha = isDimmed ? (isHoverSpotlight ? 0.42 : 0.68) : 0.96;
              ctx.fillStyle = labelColor;
              ctx.fillText(node.label, x, labelY);
              ctx.restore();
            }}
            nodePointerAreaPaint={(rawNode, color, ctx, globalScale) => {
              const node = rawNode as GraphNodeDatum;
              const x = node.x ?? 0;
              const y = node.y ?? 0;
              const radius = Math.sqrt(node.val) * 2.7 + 5;
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
              ctx.fill();
              const fontSize = Math.max(2.6, Math.min(13, 11.5 / globalScale));
              const labelY = y + Math.sqrt(node.val) * 2.7 + 5 / globalScale;
              const approxW = Math.max(24 / globalScale, node.label.length * fontSize * 0.62);
              ctx.fillRect(x - approxW / 2, labelY - 2 / globalScale, approxW, fontSize + 5 / globalScale);
            }}
          />
          <button
            type="button"
            onClick={() => fg2dRef.current?.zoomToFit?.(300, fitPadding)}
            aria-label="Fit graph to view"
            title="Fit graph to view"
            className="absolute right-3 bottom-3 inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-panel/90 text-dim shadow-sm transition-colors hover:bg-panel-2 hover:text-ink"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <ForceGraph3D
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor={canvasBg}
          nodeLabel={(rawNode) => {
            const node = rawNode as GraphNodeDatum;
            const dueTag = dueIds?.has(node.id) ? " · due" : "";
            return `${node.label} (${node.mastery}${dueTag})`;
          }}
          nodeColor={(rawNode) => {
            const node = rawNode as GraphNodeDatum;
            if (neighbors && !neighbors.has(node.id)) return isDarkTheme ? "#2a2a2e" : "#cbd5e1";
            const masteryPalette = isDarkTheme ? MASTERY_COLORS : MASTERY_COLORS_LIGHT;
            return masteryPalette[node.mastery] ?? masteryPalette.introduced;
          }}
          nodeVal={(rawNode) => (rawNode as GraphNodeDatum).val}
          linkColor={(link) => {
            const l = link as GraphLinkDatum;
            const s = typeof l.source === "object" ? l.source.id : String(l.source);
            const t = typeof l.target === "object" ? l.target.id : String(l.target);
            if (!neighbors) return idleLinkColor;
            return neighbors.has(s) && neighbors.has(t) ? activeLinkColor : mutedLinkColor;
          }}
          linkDirectionalArrowLength={3}
          linkDirectionalArrowRelPos={1}
          onNodeClick={(node) => {
            const id = String((node as GraphNodeDatum).id || "");
            if (id) onSelectNode(id);
          }}
          onNodeHover={(node) => {
            setHoveredId(node ? String((node as GraphNodeDatum).id || "") : null);
          }}
        />
      )}
    </div>
  );
}
