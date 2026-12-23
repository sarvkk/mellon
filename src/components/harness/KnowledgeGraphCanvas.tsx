"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  MASTERY_COLORS,
  type ConceptEdge,
  type ConceptNode,
  type MasteryLevel,
} from "@/lib/knowledge-graph";

export { MASTERY_COLORS };

const MASTERY_RING_ALPHA: Record<MasteryLevel, number> = {
  mastered: 1,
  practiced: 0.78,
  introduced: 0.56,
  gap: 0.45,
};

const MASTERY_RING_WIDTH: Record<MasteryLevel, number> = {
  mastered: 2.2,
  practiced: 1.8,
  introduced: 1.4,
  gap: 1.7,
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
}

interface GraphLinkDatum {
  source: string | GraphNodeDatum;
  target: string | GraphNodeDatum;
  relation: string;
  weight: number;
}

export function KnowledgeGraphCanvas({
  nodes,
  edges,
  mode,
  selectedId,
  onSelectNode,
}: {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  mode: "2d" | "3d";
  selectedId: string | null;
  onSelectNode: (id: string) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [size, setSize] = React.useState({ width: 640, height: 480 });
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [labelColor, setLabelColor] = React.useState("#94a3b8");

  React.useEffect(() => {
    const readColor = () => {
      const el = containerRef.current;
      if (!el) return;
      const color = getComputedStyle(el).getPropertyValue("--fg").trim();
      if (color) setLabelColor(color);
    };
    readColor();
    const observer = new MutationObserver(readColor);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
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
    const graphNodes: GraphNodeDatum[] = nodes.map((n) => ({
      id: n.id,
      label: n.label,
      mastery: n.mastery,
      val: Math.max(2, Math.min(10, 2 + (degree.get(n.id) ?? 0) + n.evidence.length)),
    }));
    return { nodes: graphNodes, links: validLinks };
  }, [nodes, edges, nodeIds]);

  const focusId = hoveredId ?? selectedId;

  const neighbors = React.useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    for (const e of edges) {
      if (e.source === focusId) set.add(e.target);
      if (e.target === focusId) set.add(e.source);
    }
    return set;
  }, [focusId, edges]);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-canvas">
      {mode === "2d" ? (
        <ForceGraph2D
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          cooldownTicks={90}
          onNodeClick={(node) => {
            const id = String((node as GraphNodeDatum).id || "");
            if (id) onSelectNode(id);
          }}
          onNodeHover={(node) => {
            setHoveredId(node ? String((node as GraphNodeDatum).id || "") : null);
          }}
          linkColor={(link) => {
            const l = link as GraphLinkDatum;
            const s = typeof l.source === "object" ? l.source.id : String(l.source);
            const t = typeof l.target === "object" ? l.target.id : String(l.target);
            if (!neighbors) return "rgba(148, 163, 184, 0.28)";
            return neighbors.has(s) && neighbors.has(t)
              ? "rgba(201, 168, 106, 0.72)"
              : "rgba(148, 163, 184, 0.08)";
          }}
          linkWidth={(link) => {
            const l = link as GraphLinkDatum;
            const s = typeof l.source === "object" ? l.source.id : String(l.source);
            const t = typeof l.target === "object" ? l.target.id : String(l.target);
            return neighbors && neighbors.has(s) && neighbors.has(t) ? 1.8 : 1;
          }}
          linkDirectionalArrowLength={3.5}
          linkDirectionalArrowRelPos={1}
          nodeCanvasObject={(rawNode, ctx, globalScale) => {
            const node = rawNode as GraphNodeDatum;
            const x = node.x ?? 0;
            const y = node.y ?? 0;
            const radius = Math.sqrt(node.val) * 2.4;
            const isDimmed = Boolean(neighbors && !neighbors.has(node.id));
            const isSelected = node.id === selectedId;
            const ringColor = MASTERY_COLORS[node.mastery] ?? MASTERY_COLORS.introduced;
            const ringAlpha = MASTERY_RING_ALPHA[node.mastery] ?? 0.56;
            const ringWidth = MASTERY_RING_WIDTH[node.mastery] ?? 1.4;

            ctx.save();
            ctx.globalAlpha = isDimmed ? 0.12 : ringAlpha;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, 2 * Math.PI, false);
            ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
            ctx.fill();
            ctx.lineWidth = ringWidth / globalScale;
            ctx.strokeStyle = ringColor;
            ctx.stroke();

            if (isSelected || node.id === hoveredId) {
              ctx.beginPath();
              ctx.arc(x, y, radius + 3.5 / globalScale, 0, 2 * Math.PI, false);
              ctx.globalAlpha = 0.9;
              ctx.lineWidth = 1.1 / globalScale;
              ctx.strokeStyle = isSelected ? "#6ba7d6" : "#94a3b8";
              ctx.stroke();
            }

            const fontSize = Math.max(9, Math.min(13, 11.5 / globalScale));
            ctx.font = `${isSelected ? 600 : 500} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.globalAlpha = isDimmed ? 0.25 : 0.92;
            ctx.fillStyle = labelColor;
            ctx.fillText(node.label, x, y + radius + 3 / globalScale);
            ctx.restore();
          }}
          nodePointerAreaPaint={(rawNode, color, ctx) => {
            const node = rawNode as GraphNodeDatum;
            const radius = Math.sqrt(node.val) * 2.4 + 4;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x ?? 0, node.y ?? 0, radius, 0, 2 * Math.PI, false);
            ctx.fill();
          }}
        />
      ) : (
        <ForceGraph3D
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="#050505"
          nodeLabel={(rawNode) => {
            const node = rawNode as GraphNodeDatum;
            return `${node.label} (${node.mastery})`;
          }}
          nodeColor={(rawNode) => {
            const node = rawNode as GraphNodeDatum;
            if (neighbors && !neighbors.has(node.id)) return "#2a2a2e";
            return MASTERY_COLORS[node.mastery] ?? MASTERY_COLORS.introduced;
          }}
          nodeVal={(rawNode) => (rawNode as GraphNodeDatum).val}
          linkColor={(link) => {
            const l = link as GraphLinkDatum;
            const s = typeof l.source === "object" ? l.source.id : String(l.source);
            const t = typeof l.target === "object" ? l.target.id : String(l.target);
            if (!neighbors) return "rgba(148, 163, 184, 0.35)";
            return neighbors.has(s) && neighbors.has(t) ? "#c9a86a" : "rgba(148, 163, 184, 0.08)";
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
