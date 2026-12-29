import {
  canonicalEdgeKey,
  type ConceptEdge,
  type ConceptNode,
  type ConceptRelation,
} from "./knowledge-graph";
import { buildPrerequisiteIndex } from "./fsrs";

export interface SavedNodePosition {
  x: number;
  y: number;
  pinned?: boolean;
}

export type GraphLayoutMap = Record<string, SavedNodePosition>;

const GRAPH_LAYOUT_STORAGE_KEY = "mellon-kg-layout:v1";
const MAX_SAVED_POSITIONS = 4000;

export function loadGraphLayout(): GraphLayoutMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GRAPH_LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: GraphLayoutMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as { x?: unknown; y?: unknown; pinned?: unknown };
      if (typeof obj.x === "number" && Number.isFinite(obj.x) && typeof obj.y === "number" && Number.isFinite(obj.y)) {
        out[id] = {
          x: Math.round(obj.x * 10) / 10,
          y: Math.round(obj.y * 10) / 10,
          ...(obj.pinned === true ? { pinned: true } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveGraphLayout(layout: GraphLayoutMap): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(layout);
    const trimmed =
      entries.length > MAX_SAVED_POSITIONS
        ? Object.fromEntries(entries.slice(entries.length - MAX_SAVED_POSITIONS))
        : layout;
    window.localStorage.setItem(GRAPH_LAYOUT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors.
  }
}

export interface PrerequisiteLayerAnalysis {
  layerByNode: Map<string, number>;
  maxLayer: number;
  cycleNodeIds: Set<string>;
  hasHierarchy: boolean;
}

/**
 * Computes topological prerequisite depth (0 = foundation, maxLayer = advanced)
 * using Tarjan's SCC condensation so circular prerequisites never infinite-loop
 * and are explicitly surfaced in `cycleNodeIds`.
 */
export function computePrerequisiteLayers(
  nodes: readonly Pick<ConceptNode, "id">[],
  edges: readonly ConceptEdge[],
): PrerequisiteLayerAnalysis {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const outgoing = new Map<string, string[]>();
  let prereqEdgeCount = 0;

  for (const e of edges) {
    if (e.relation !== "prerequisite") continue;
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target) || e.source === e.target) continue;
    prereqEdgeCount += 1;
    const list = outgoing.get(e.source) ?? [];
    list.push(e.target);
    outgoing.set(e.source, list);
  }

  if (prereqEdgeCount === 0) {
    const layerByNode = new Map<string, number>();
    for (const n of nodes) layerByNode.set(n.id, 0);
    return { layerByNode, maxLayer: 0, cycleNodeIds: new Set(), hasHierarchy: false };
  }

  // Iterative Tarjan SCC on prerequisite graph (safe on 10,000+ node chains)
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const tarjanStack: string[] = [];
  const sccs: string[][] = [];

  for (const startNode of nodes) {
    if (indices.has(startNode.id)) continue;

    const callStack: Array<{ v: string; neighbors: string[]; ni: number }> = [
      { v: startNode.id, neighbors: outgoing.get(startNode.id) ?? [], ni: 0 },
    ];
    indices.set(startNode.id, index);
    lowlink.set(startNode.id, index);
    index += 1;
    tarjanStack.push(startNode.id);
    onStack.add(startNode.id);

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1];
      if (frame.ni < frame.neighbors.length) {
        const w = frame.neighbors[frame.ni++];
        if (!indices.has(w)) {
          indices.set(w, index);
          lowlink.set(w, index);
          index += 1;
          tarjanStack.push(w);
          onStack.add(w);
          callStack.push({ v: w, neighbors: outgoing.get(w) ?? [], ni: 0 });
        } else if (onStack.has(w)) {
          lowlink.set(frame.v, Math.min(lowlink.get(frame.v)!, indices.get(w)!));
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1];
          lowlink.set(parent.v, Math.min(lowlink.get(parent.v)!, lowlink.get(frame.v)!));
        }
        if (lowlink.get(frame.v) === indices.get(frame.v)) {
          const comp: string[] = [];
          let w = "";
          while (w !== frame.v) {
            w = tarjanStack.pop()!;
            onStack.delete(w);
            comp.push(w);
          }
          sccs.push(comp);
        }
      }
    }
  }

  const compByNode = new Map<string, number>();
  const cycleNodeIds = new Set<string>();
  for (let c = 0; c < sccs.length; c++) {
    const members = sccs[c];
    if (members.length > 1) {
      for (const id of members) cycleNodeIds.add(id);
    }
    for (const id of members) compByNode.set(id, c);
  }

  // Build condensed DAG between SCCs
  const dagOut = new Map<number, Set<number>>();
  const inDegree = new Int32Array(sccs.length);
  for (const [src, targets] of outgoing) {
    const cs = compByNode.get(src)!;
    for (const dst of targets) {
      const ct = compByNode.get(dst)!;
      if (cs === ct) continue;
      let set = dagOut.get(cs);
      if (!set) {
        set = new Set<number>();
        dagOut.set(cs, set);
      }
      if (!set.has(ct)) {
        set.add(ct);
        inDegree[ct] += 1;
      }
    }
  }

  // Kahn longest-path layering
  const queue: number[] = [];
  const compLayer = new Int32Array(sccs.length);
  for (let c = 0; c < sccs.length; c++) {
    if (inDegree[c] === 0) queue.push(c);
  }

  let head = 0;
  let maxLayer = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nextLayer = compLayer[u] + 1;
    for (const v of dagOut.get(u) ?? []) {
      if (nextLayer > compLayer[v]) {
        compLayer[v] = nextLayer;
        if (nextLayer > maxLayer) maxLayer = nextLayer;
      }
      inDegree[v] -= 1;
      if (inDegree[v] === 0) queue.push(v);
    }
  }

  const layerByNode = new Map<string, number>();
  for (const n of nodes) {
    const comp = compByNode.get(n.id);
    layerByNode.set(n.id, comp !== undefined ? compLayer[comp] : 0);
  }

  return {
    layerByNode,
    maxLayer,
    cycleNodeIds,
    hasHierarchy: maxLayer > 0,
  };
}

export interface BlockingPathResult {
  blockerIds: Set<string>;
  rootBlockerId: string | null;
  pathNodeIds: Set<string>;
  pathEdgeKeys: Set<string>;
  /** Ordered chain from root blocker -> ... -> targetId */
  shortestChain: string[];
}

/**
 * Answers "What is preventing me from understanding this concept?"
 * Walks upstream prerequisite edges from `targetId` to find unresolved gaps,
 * due prerequisites, or unpracticed foundations and returns the shortest
 * actionable remediation chain.
 */
export function findBlockingPath(
  targetId: string,
  nodes: readonly ConceptNode[],
  edges: readonly ConceptEdge[],
  dueIds: ReadonlySet<string>,
): BlockingPathResult {
  const empty: BlockingPathResult = {
    blockerIds: new Set(),
    rootBlockerId: null,
    pathNodeIds: new Set(),
    pathEdgeKeys: new Set(),
    shortestChain: [],
  };

  const nodeById = new Map<string, ConceptNode>();
  for (const n of nodes) nodeById.set(n.id, n);
  const target = nodeById.get(targetId);
  if (!target) return empty;

  const incoming = buildPrerequisiteIndex(edges);

  // BFS upstream from targetId, tracking parent toward targetId
  const childTowardTarget = new Map<string, string>();
  const depth = new Map<string, number>([[targetId, 0]]);
  const queue: string[] = [targetId];
  let head = 0;

  const blockerCandidates: Array<{ id: string; severity: number; dist: number }> = [];

  while (head < queue.length) {
    const curr = queue[head++];
    const currDepth = depth.get(curr) ?? 0;
    if (currDepth >= 8) continue;

    for (const prereqId of incoming.get(curr) ?? []) {
      if (depth.has(prereqId)) continue;
      const prereq = nodeById.get(prereqId);
      if (!prereq) continue;
      depth.set(prereqId, currDepth + 1);
      childTowardTarget.set(prereqId, curr);
      queue.push(prereqId);

      // Classify how strongly this prerequisite is blocking progress
      if (prereq.mastery === "gap") {
        blockerCandidates.push({ id: prereqId, severity: 3, dist: currDepth + 1 });
      } else if (dueIds.has(prereqId)) {
        blockerCandidates.push({ id: prereqId, severity: 2, dist: currDepth + 1 });
      } else if (prereq.mastery === "introduced") {
        blockerCandidates.push({ id: prereqId, severity: 1, dist: currDepth + 1 });
      }
    }
  }

  if (blockerCandidates.length === 0) return empty;

  // Prefer deepest root gap first (fix foundations before dependents), else highest severity.
  blockerCandidates.sort((a, b) => b.severity - a.severity || b.dist - a.dist);

  const blockerIds = new Set(blockerCandidates.map((c) => c.id));
  const rootBlockerId = blockerCandidates[0].id;
  const pathNodeIds = new Set<string>([targetId]);
  const pathEdgeKeys = new Set<string>();

  // Reconstruct paths from all blockers to targetId
  for (const cand of blockerCandidates) {
    let cursor: string | undefined = cand.id;
    while (cursor && cursor !== targetId) {
      pathNodeIds.add(cursor);
      const next = childTowardTarget.get(cursor);
      if (!next) break;
      pathEdgeKeys.add(canonicalEdgeKey(cursor, next, "prerequisite"));
      cursor = next;
    }
  }

  const shortestChain: string[] = [];
  let cursor: string | undefined = rootBlockerId;
  while (cursor) {
    shortestChain.push(cursor);
    if (cursor === targetId) break;
    cursor = childTowardTarget.get(cursor);
  }

  return {
    blockerIds,
    rootBlockerId,
    pathNodeIds,
    pathEdgeKeys,
    shortestChain,
  };
}

export type NeighborhoodDirection = "both" | "upstream" | "downstream";

export interface NeighborhoodResult {
  nodeIds: Set<string>;
  hopByNode: Map<string, number>;
  directIncidentEdgeKeys: Set<string>;
  subgraphEdgeKeys: Set<string>;
}

export function computeNeighborhood(
  focusId: string,
  edges: readonly ConceptEdge[],
  options: {
    hops?: 1 | 2 | 3;
    direction?: NeighborhoodDirection;
    relations?: ReadonlySet<ConceptRelation>;
  } = {},
): NeighborhoodResult {
  const maxHops = options.hops ?? 1;
  const direction = options.direction ?? "both";
  const relations = options.relations;

  const outgoing = new Map<string, Array<{ id: string; key: string }>>();
  const incoming = new Map<string, Array<{ id: string; key: string }>>();
  const directIncidentEdgeKeys = new Set<string>();

  for (const e of edges) {
    if (relations && !relations.has(e.relation)) continue;
    const key = canonicalEdgeKey(e.source, e.target, e.relation);
    const isDirected = e.relation === "prerequisite" || e.relation === "part_of";

    if (e.source === focusId || e.target === focusId) {
      if (direction === "both" || !isDirected) {
        directIncidentEdgeKeys.add(key);
      } else if (direction === "upstream" && e.target === focusId) {
        directIncidentEdgeKeys.add(key);
      } else if (direction === "downstream" && e.source === focusId) {
        directIncidentEdgeKeys.add(key);
      }
    }

    const outList = outgoing.get(e.source) ?? [];
    outList.push({ id: e.target, key });
    outgoing.set(e.source, outList);

    const inList = incoming.get(e.target) ?? [];
    inList.push({ id: e.source, key });
    incoming.set(e.target, inList);

    if (!isDirected) {
      const revOut = outgoing.get(e.target) ?? [];
      revOut.push({ id: e.source, key });
      outgoing.set(e.target, revOut);

      const revIn = incoming.get(e.source) ?? [];
      revIn.push({ id: e.target, key });
      incoming.set(e.source, revIn);
    }
  }

  const hopByNode = new Map<string, number>([[focusId, 0]]);
  const subgraphEdgeKeys = new Set<string>();
  const queue: string[] = [focusId];
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    const currHop = hopByNode.get(curr) ?? 0;
    if (currHop >= maxHops) continue;

    const nextEdges: Array<{ id: string; key: string }> = [];
    if (direction === "both" || direction === "upstream") {
      nextEdges.push(...(incoming.get(curr) ?? []));
    }
    if (direction === "both" || direction === "downstream") {
      nextEdges.push(...(outgoing.get(curr) ?? []));
    }

    for (const step of nextEdges) {
      subgraphEdgeKeys.add(step.key);
      if (!hopByNode.has(step.id)) {
        hopByNode.set(step.id, currHop + 1);
        queue.push(step.id);
      }
    }
  }

  return {
    nodeIds: new Set(hopByNode.keys()),
    hopByNode,
    directIncidentEdgeKeys,
    subgraphEdgeKeys,
  };
}

/**
 * Returns every non-due `introduced` concept whose prerequisites are all
 * practiced or mastered (not capped to 6 like the queue banner).
 */
export function computeFrontierIds(
  nodes: readonly ConceptNode[],
  edges: readonly ConceptEdge[],
  dueIds: ReadonlySet<string>,
): Set<string> {
  const nodeById = new Map<string, ConceptNode>();
  for (const n of nodes) nodeById.set(n.id, n);
  const prereqsByTarget = buildPrerequisiteIndex(edges);

  const frontier = new Set<string>();
  for (const node of nodes) {
    if (node.mastery !== "introduced" || dueIds.has(node.id)) continue;
    const prereqs = prereqsByTarget.get(node.id) ?? [];
    const allReady = prereqs.every((pid) => {
      const p = nodeById.get(pid);
      return p && (p.mastery === "practiced" || p.mastery === "mastered");
    });
    if (allReady) frontier.add(node.id);
  }
  return frontier;
}

/**
 * Counts how many downstream concepts transitively depend on each node via
 * `prerequisite` edges (useful for spotting high-leverage review targets).
 */
export function computeDownstreamUnlockCounts(
  nodes: readonly Pick<ConceptNode, "id">[],
  edges: readonly ConceptEdge[],
  maxDepth = 5,
): Map<string, number> {
  const outgoing = new Map<string, string[]>();
  for (const e of edges) {
    if (e.relation !== "prerequisite") continue;
    const list = outgoing.get(e.source) ?? [];
    list.push(e.target);
    outgoing.set(e.source, list);
  }

  const counts = new Map<string, number>();
  for (const n of nodes) {
    const visited = new Set<string>([n.id]);
    const queue: Array<{ id: string; depth: number }> = [{ id: n.id, depth: 0 }];
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      if (curr.depth >= maxDepth) continue;
      for (const next of outgoing.get(curr.id) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push({ id: next, depth: curr.depth + 1 });
      }
    }
    counts.set(n.id, visited.size - 1);
  }
  return counts;
}

export interface CommunityAnalysis {
  communityByNode: Map<string, number>;
  hubIds: Set<string>;
}

/**
 * Deterministic label-propagation clustering + per-community hub identification
 * so Overview zoom can prioritize representative landmark labels cleanly.
 */
export function computeCommunities(
  nodes: readonly Pick<ConceptNode, "id">[],
  edges: readonly ConceptEdge[],
  maxHubs = 14,
): CommunityAnalysis {
  const adj = new Map<string, Array<{ id: string; w: number }>>();
  const degree = new Map<string, number>();
  const nodeSet = new Set(nodes.map((n) => n.id));

  for (const n of nodes) {
    adj.set(n.id, []);
    degree.set(n.id, 0);
  }
  for (const e of edges) {
    if (!nodeSet.has(e.source) || !nodeSet.has(e.target) || e.source === e.target) continue;
    const w = e.relation === "prerequisite" ? 2 : Math.max(1, e.weight || 1);
    adj.get(e.source)!.push({ id: e.target, w });
    adj.get(e.target)!.push({ id: e.source, w });
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  const label = new Map<string, number>();
  nodes.forEach((n, idx) => label.set(n.id, idx));

  const orderedIds = nodes.map((n) => n.id);
  for (let iter = 0; iter < 6; iter++) {
    let changed = false;
    for (const id of orderedIds) {
      const neighbors = adj.get(id)!;
      if (neighbors.length === 0) continue;
      const tally = new Map<number, number>();
      for (const nb of neighbors) {
        const l = label.get(nb.id)!;
        tally.set(l, (tally.get(l) ?? 0) + nb.w);
      }
      let bestLabel = label.get(id)!;
      let bestWeight = -1;
      for (const [cand, w] of tally) {
        if (w > bestWeight || (w === bestWeight && cand < bestLabel)) {
          bestWeight = w;
          bestLabel = cand;
        }
      }
      if (bestLabel !== label.get(id)) {
        label.set(id, bestLabel);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Normalize community indices to 0..k-1 and pick the highest-degree hub per community
  const remap = new Map<number, number>();
  const communityByNode = new Map<string, number>();
  const bestByCommunity = new Map<number, { id: string; deg: number }>();

  for (const n of nodes) {
    const raw = label.get(n.id) ?? 0;
    let cid = remap.get(raw);
    if (cid === undefined) {
      cid = remap.size;
      remap.set(raw, cid);
    }
    communityByNode.set(n.id, cid);
    const deg = degree.get(n.id) ?? 0;
    const prev = bestByCommunity.get(cid);
    if (!prev || deg > prev.deg) {
      bestByCommunity.set(cid, { id: n.id, deg });
    }
  }

  const sortedHubs = Array.from(bestByCommunity.values())
    .sort((a, b) => b.deg - a.deg)
    .slice(0, maxHubs)
    .map((entry) => entry.id);

  return {
    communityByNode,
    hubIds: new Set(sortedHubs),
  };
}

/**
 * Seeds deterministic positions by concept ID, preserving saved coordinates and
 * placing newly added nodes near their positioned neighbors so filters or
 * additions never reset spatial memory.
 */
export function seedNodePositions(
  nodes: readonly Pick<ConceptNode, "id">[],
  edges: readonly ConceptEdge[],
  saved: GraphLayoutMap,
): Map<string, SavedNodePosition> {
  const positions = new Map<string, SavedNodePosition>();
  const adj = new Map<string, string[]>();

  for (const n of nodes) {
    if (Object.hasOwn(saved, n.id)) {
      const existing = saved[n.id];
      if (
        existing &&
        typeof existing.x === "number" &&
        Number.isFinite(existing.x) &&
        typeof existing.y === "number" &&
        Number.isFinite(existing.y)
      ) {
        positions.set(n.id, existing);
      }
    }
  }
  for (const e of edges) {
    const a = adj.get(e.source) ?? [];
    a.push(e.target);
    adj.set(e.source, a);
    const b = adj.get(e.target) ?? [];
    b.push(e.source);
    adj.set(e.target, b);
  }

  const goldenAngle = 2.399963229728653;
  let unplacedIdx = 0;

  for (const n of nodes) {
    if (positions.has(n.id)) continue;

    // Average already-placed neighbors if any exist
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const nb of adj.get(n.id) ?? []) {
      const p = positions.get(nb);
      if (p) {
        sumX += p.x;
        sumY += p.y;
        count += 1;
      }
    }

    if (count > 0) {
      const angle = unplacedIdx * goldenAngle;
      positions.set(n.id, {
        x: sumX / count + Math.cos(angle) * 48,
        y: sumY / count + Math.sin(angle) * 48,
      });
    } else {
      const r = 46 * Math.sqrt(unplacedIdx + 1);
      const angle = unplacedIdx * goldenAngle;
      positions.set(n.id, {
        x: Math.cos(angle) * r * 1.28,
        y: Math.sin(angle) * r,
      });
    }
    unplacedIdx += 1;
  }

  return positions;
}
