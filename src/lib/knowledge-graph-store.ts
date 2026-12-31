import { recoverAssessments, unassessedEvidenceDigest } from "./recover-assessments";
import type { HarnessTurn, LearningMode } from "./acp/protocol";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ensureStartupMaintenance, getMellonHome } from "./backup";
import { writeFileAtomic } from "./fs-atomic";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  canonicalEdgeKey,
  consolidateConcepts,
  ensureNodeFsrs,
  getNodePrimaryPrompt,
  gradeConceptInGraph,
  mergeConceptsIntoGraph,
  needsConceptConsolidation,
  reconcileKnowledgeGraphs,
  type ConceptEdge,
  type ConceptNode,
  type FsrsRating,
  type KnowledgeGraphData,
  type MasteryLevel,
} from "./knowledge-graph";
import { getLocalDatabase, type LocalDb } from "./local-db";
import { SCHEMA_VERSIONS, loadVersionedJson } from "./store-schema";

const GRAPH_META_KEYS = [
  "knowledge_graph_updated_at",
  "knowledge_graph_revision",
  "knowledge_graph_tombstones",
  "knowledge_graph_edge_tombstones",
] as const;

interface ConceptRow {
  id: string;
  label: string;
  summary: string;
  mastery: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  due_at: string;
  updated_at: string;
  data: string;
}

interface RecallPromptRow {
  id: string;
  concept_id: string;
  question: string;
  hint: string | null;
  expected_invariant: string | null;
  source: string;
  created_at: string;
}

interface EdgeRow {
  source: string;
  target: string;
  relation: string;
  weight: number;
  data: string;
}

interface GraphDbSnapshot {
  graph: KnowledgeGraphData | null;
  conceptRows: ConceptRow[];
  edgeRows: EdgeRow[];
}

interface FileStatSignature {
  exists: boolean;
  mtimeMs: number;
  size: number;
  ino: number;
}

interface GraphCacheEntry {
  jsonPath: string;
  dataVersion: number | null;
  revision: string | undefined;
  jsonStat: FileStatSignature;
  bakStat: FileStatSignature;
  graph: KnowledgeGraphData;
}

interface StudyGraphCacheEntry {
  dataVersion: number | null;
  turnsWriteEpoch: number;
  graphRevision: string;
  unassessedDigest: string | undefined;
}

const graphCache = new WeakMap<LocalDb, GraphCacheEntry>();
// Metadata-only marker: never cache the graph object here or populate it from loadKnowledgeGraphFromStore().
const studyGraphCache = new WeakMap<LocalDb, StudyGraphCacheEntry>();

function graphJsonPath(): string {
  return path.join(getMellonHome(), "knowledge-graph.json");
}

function statSignature(filePath: string): FileStatSignature {
  try {
    const st = fs.statSync(filePath);
    return { exists: true, mtimeMs: st.mtimeMs, size: st.size, ino: st.ino };
  } catch {
    return { exists: false, mtimeMs: 0, size: 0, ino: 0 };
  }
}

function sameStat(a: FileStatSignature, b: FileStatSignature): boolean {
  return (
    a.exists === b.exists &&
    a.mtimeMs === b.mtimeMs &&
    a.size === b.size &&
    a.ino === b.ino
  );
}

function cloneGraph(graph: KnowledgeGraphData): KnowledgeGraphData {
  return {
    ...graph,
    ...(graph.tombstones ? { tombstones: { ...graph.tombstones } } : {}),
    nodes: graph.nodes.map((node) => ({
      ...node,
      trackIds: [...node.trackIds],
      projectIds: [...node.projectIds],
      evidence: node.evidence.map((entry) => ({ ...entry })),
      ...(node.fsrs ? { fsrs: { ...node.fsrs } } : {}),
      ...(node.recallPrompts
        ? { recallPrompts: node.recallPrompts.map((prompt) => ({ ...prompt })) }
        : {}),
    })),
    edges: graph.edges.map((edge) => ({
      ...edge,
      trackIds: [...edge.trackIds],
    })),
  };
}

function readDataVersion(db: LocalDb): number | null {
  if (db.kind !== "node:sqlite") return null;
  const row = db.get<{ data_version?: number }>("PRAGMA data_version");
  return typeof row?.data_version === "number" ? row.data_version : null;
}

function parseMetaString(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "string" ? parsed : raw;
  } catch {
    return raw;
  }
}

function parseTombstones(raw: string | undefined): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v) clean[k] = v;
    }
    return Object.keys(clean).length > 0 ? clean : undefined;
  } catch {
    return undefined;
  }
}

function readRevisionFromDb(db: LocalDb): string | undefined {
  const row = db.get<{ value: string }>(
    "SELECT value FROM app_state WHERE key = 'knowledge_graph_revision'",
  );
  return parseMetaString(row?.value);
}

function readGraphMeta(db: LocalDb): {
  updatedAt: string | undefined;
  revision: string | undefined;
  tombstones: Record<string, string> | undefined;
  edgeTombstones: Record<string, string> | undefined;
} {
  const rows = db.all<{ key: string; value: string }>(
    "SELECT key, value FROM app_state WHERE key IN (?, ?, ?, ?)",
    [...GRAPH_META_KEYS],
  );
  let rawUpdatedAt: string | undefined;
  let rawRevision: string | undefined;
  let rawTombstones: string | undefined;
  let rawEdgeTombstones: string | undefined;
  for (const row of rows) {
    if (row.key === "knowledge_graph_updated_at") rawUpdatedAt = row.value;
    else if (row.key === "knowledge_graph_revision") rawRevision = row.value;
    else if (row.key === "knowledge_graph_tombstones") rawTombstones = row.value;
    else if (row.key === "knowledge_graph_edge_tombstones") rawEdgeTombstones = row.value;
  }
  return {
    updatedAt: parseMetaString(rawUpdatedAt),
    revision: parseMetaString(rawRevision),
    tombstones: parseTombstones(rawTombstones),
    edgeTombstones: parseTombstones(rawEdgeTombstones),
  };
}

function readConceptRows(db: LocalDb): ConceptRow[] {
  return db.all<ConceptRow>(
    "SELECT id, label, summary, mastery, stability, difficulty, reps, lapses, due_at, updated_at, data FROM knowledge_concepts",
  );
}

function readEdgeRows(db: LocalDb): EdgeRow[] {
  return db.all<EdgeRow>("SELECT source, target, relation, weight, data FROM knowledge_edges");
}

function readGraphSnapshotFromDb(db: LocalDb): GraphDbSnapshot {
  const conceptRows = readConceptRows(db);
  const edgeRows = readEdgeRows(db);
  const { updatedAt, revision, tombstones, edgeTombstones } = readGraphMeta(db);
  if (conceptRows.length === 0 && edgeRows.length === 0 && !updatedAt && !tombstones && !edgeTombstones) {
    return { graph: null, conceptRows, edgeRows };
  }

  const nodes: ConceptNode[] = [];
  for (const row of conceptRows) {
    try {
      const parsed = JSON.parse(row.data) as ConceptNode;
      if (parsed && typeof parsed.id === "string") nodes.push(parsed);
    } catch {
      // skip corrupt row
    }
  }

  const edges: ConceptEdge[] = [];
  for (const row of edgeRows) {
    try {
      const parsed = JSON.parse(row.data) as ConceptEdge;
      if (parsed && typeof parsed.source === "string" && typeof parsed.target === "string") {
        edges.push(parsed);
      }
    } catch {
      // skip corrupt row
    }
  }

  return {
    graph: {
      version: 1,
      updatedAt: updatedAt ?? "",
      revision,
      ...(tombstones ? { tombstones } : {}),
      ...(edgeTombstones ? { edgeTombstones } : {}),
      nodes,
      edges,
    },
    conceptRows,
    edgeRows,
  };
}

function edgeDiffKey(source: string, target: string, relation: string): string {
  return JSON.stringify([source, target, relation]);
}

function deleteIds(
  db: LocalDb,
  table: "knowledge_concepts" | "recall_prompts",
  ids: string[],
): void {
  for (let i = 0; i < ids.length; i += STUDY_TRACK_BATCH_SIZE) {
    const batch = ids.slice(i, i + STUDY_TRACK_BATCH_SIZE);
    const placeholders = batch.map(() => "?").join(", ");
    db.run(`DELETE FROM ${table} WHERE id IN (${placeholders})`, batch);
  }
}

function writeGraphToDb(
  db: LocalDb,
  graph: KnowledgeGraphData,
  nowMs = Date.now(),
  existing?: Pick<GraphDbSnapshot, "conceptRows" | "edgeRows">,
): void {
  graphCache.delete(db);
  const updatedAt = graph.updatedAt || new Date(nowMs).toISOString();
  const revision = graph.revision || randomUUID();
  try {
    db.transaction(() => {
      const existingConcepts = new Map(
        (existing?.conceptRows ?? readConceptRows(db)).map((row) => [row.id, row]),
      );
      const existingEdges = new Map(
        (existing?.edgeRows ?? readEdgeRows(db)).map((row) => [
          edgeDiffKey(row.source, row.target, row.relation),
          row,
        ]),
      );
      const existingPrompts = new Map(
        db
          .all<RecallPromptRow>(
            "SELECT id, concept_id, question, hint, expected_invariant, source, created_at FROM recall_prompts",
          )
          .map((row) => [row.id, row]),
      );

      const nextConcepts = new Map<string, ConceptRow>();
      const nextPrompts = new Map<string, RecallPromptRow>();
      for (const node of graph.nodes) {
        const fsrs = ensureNodeFsrs(node, nowMs);
        const normalizedNode: ConceptNode = { ...node, fsrs };
        nextConcepts.set(node.id, {
          id: node.id,
          label: node.label,
          summary: node.summary ?? "",
          mastery: node.mastery,
          stability: fsrs.stability,
          difficulty: fsrs.difficulty,
          reps: fsrs.reps,
          lapses: fsrs.lapses,
          due_at: fsrs.dueAt,
          updated_at: node.updatedAt || updatedAt,
          data: JSON.stringify(normalizedNode),
        });

        const prompts =
          node.recallPrompts && node.recallPrompts.length > 0
            ? node.recallPrompts
            : [getNodePrimaryPrompt(node)];
        for (const p of prompts) {
          nextPrompts.set(p.id, {
            id: p.id,
            concept_id: node.id,
            question: p.question,
            hint: p.hint ?? null,
            expected_invariant: p.expectedInvariant ?? null,
            source: p.source,
            created_at: p.createdAt || updatedAt,
          });
        }
      }

      const removedConceptIds: string[] = [];
      for (const id of existingConcepts.keys()) {
        if (!nextConcepts.has(id)) removedConceptIds.push(id);
      }
      if (removedConceptIds.length > 0) {
        deleteIds(db, "knowledge_concepts", removedConceptIds);
      }

      for (const [id, next] of nextConcepts) {
        const prev = existingConcepts.get(id);
        if (
          prev &&
          prev.label === next.label &&
          prev.summary === next.summary &&
          prev.mastery === next.mastery &&
          prev.stability === next.stability &&
          prev.difficulty === next.difficulty &&
          prev.reps === next.reps &&
          prev.lapses === next.lapses &&
          prev.due_at === next.due_at &&
          prev.updated_at === next.updated_at &&
          prev.data === next.data
        ) {
          continue;
        }
        db.run(
          `INSERT INTO knowledge_concepts
            (id, label, summary, mastery, stability, difficulty, reps, lapses, due_at, updated_at, data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             label = excluded.label,
             summary = excluded.summary,
             mastery = excluded.mastery,
             stability = excluded.stability,
             difficulty = excluded.difficulty,
             reps = excluded.reps,
             lapses = excluded.lapses,
             due_at = excluded.due_at,
             updated_at = excluded.updated_at,
             data = excluded.data`,
          [
            next.id,
            next.label,
            next.summary,
            next.mastery,
            next.stability,
            next.difficulty,
            next.reps,
            next.lapses,
            next.due_at,
            next.updated_at,
            next.data,
          ],
        );
      }

      const removedPromptIds: string[] = [];
      for (const id of existingPrompts.keys()) {
        if (!nextPrompts.has(id)) removedPromptIds.push(id);
      }
      if (removedPromptIds.length > 0) {
        deleteIds(db, "recall_prompts", removedPromptIds);
      }

      for (const [id, next] of nextPrompts) {
        const prev = existingPrompts.get(id);
        if (
          prev &&
          prev.concept_id === next.concept_id &&
          prev.question === next.question &&
          prev.hint === next.hint &&
          prev.expected_invariant === next.expected_invariant &&
          prev.source === next.source &&
          prev.created_at === next.created_at
        ) {
          continue;
        }
        db.run(
          `INSERT INTO recall_prompts
            (id, concept_id, question, hint, expected_invariant, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             concept_id = excluded.concept_id,
             question = excluded.question,
             hint = excluded.hint,
             expected_invariant = excluded.expected_invariant,
             source = excluded.source,
             created_at = excluded.created_at`,
          [
            next.id,
            next.concept_id,
            next.question,
            next.hint,
            next.expected_invariant,
            next.source,
            next.created_at,
          ],
        );
      }

      const nextEdges = new Map<string, EdgeRow>();
      for (const edge of graph.edges) {
        nextEdges.set(edgeDiffKey(edge.source, edge.target, edge.relation), {
          source: edge.source,
          target: edge.target,
          relation: edge.relation,
          weight: edge.weight ?? 1,
          data: JSON.stringify(edge),
        });
      }

      for (const [key, prev] of existingEdges) {
        if (!nextEdges.has(key)) {
          db.run(
            "DELETE FROM knowledge_edges WHERE source = ? AND target = ? AND relation = ?",
            [prev.source, prev.target, prev.relation],
          );
        }
      }

      for (const [key, next] of nextEdges) {
        const prev = existingEdges.get(key);
        if (prev && prev.weight === next.weight && prev.data === next.data) continue;
        db.run(
          `INSERT INTO knowledge_edges (source, target, relation, weight, data)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(source, target, relation) DO UPDATE SET
             weight = excluded.weight,
             data = excluded.data`,
          [next.source, next.target, next.relation, next.weight, next.data],
        );
      }

      db.run(
        `INSERT INTO app_state (key, value, updated_at) VALUES
           ('knowledge_graph_updated_at', ?, ?),
           ('knowledge_graph_revision', ?, ?),
           ('knowledge_graph_tombstones', ?, ?),
           ('knowledge_graph_edge_tombstones', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [
          JSON.stringify(updatedAt),
          updatedAt,
          JSON.stringify(revision),
          updatedAt,
          JSON.stringify(graph.tombstones ?? {}),
          updatedAt,
          JSON.stringify(graph.edgeTombstones ?? {}),
          updatedAt,
        ],
      );
    });
  } catch (err) {
    graphCache.delete(db);
    throw err;
  }
}

async function loadJsonGraph(jsonPath: string): Promise<KnowledgeGraphData | null> {
  const fromJson = await loadVersionedJson<Partial<KnowledgeGraphData>>(
    jsonPath,
    "knowledgeGraph",
  );
  if (!fromJson) return null;
  return {
    version: SCHEMA_VERSIONS.knowledgeGraph,
    updatedAt: typeof fromJson.updatedAt === "string" ? fromJson.updatedAt : "",
    revision: typeof fromJson.revision === "string" ? fromJson.revision : undefined,
    ...(fromJson.tombstones && typeof fromJson.tombstones === "object"
      ? { tombstones: fromJson.tombstones }
      : {}),
    ...(fromJson.edgeTombstones && typeof fromJson.edgeTombstones === "object"
      ? { edgeTombstones: fromJson.edgeTombstones }
      : {}),
    nodes: Array.isArray(fromJson.nodes) ? fromJson.nodes : [],
    edges: Array.isArray(fromJson.edges) ? fromJson.edges : [],
  };
}

function resolveGraphWithJson(
  fromDb: KnowledgeGraphData | null,
  jsonGraph: KnowledgeGraphData | null,
  nowMs: number,
): { graph: KnowledgeGraphData; shouldPersist: boolean } {
  if (!fromDb && jsonGraph) {
    return { graph: jsonGraph, shouldPersist: true };
  }
  if (fromDb && jsonGraph) {
    const dbTs = Date.parse(fromDb.updatedAt || "");
    const jsonTs = Date.parse(jsonGraph.updatedAt || "");
    if (Number.isFinite(jsonTs) && (!Number.isFinite(dbTs) || jsonTs > dbTs)) {
      return {
        graph: reconcileKnowledgeGraphs(fromDb, jsonGraph, [], nowMs),
        shouldPersist: true,
      };
    }
    return { graph: fromDb, shouldPersist: false };
  }
  return { graph: fromDb ?? cloneGraph(EMPTY_KNOWLEDGE_GRAPH), shouldPersist: false };
}

function normalizeForStore(
  graph: KnowledgeGraphData,
  nowMs: number,
  fallbackTombstones?: Record<string, string>,
): KnowledgeGraphData {
  const nextNodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const presentIds = new Set(nextNodes.map((n) => n.id));
  const preservedTombstones: Record<string, string> = {};
  for (const [id, ts] of Object.entries(graph.tombstones ?? fallbackTombstones ?? {})) {
    if (!presentIds.has(id)) preservedTombstones[id] = ts;
  }
  const nextEdges = Array.isArray(graph.edges) ? graph.edges : [];
  const presentEdgeKeys = new Set(
    nextEdges.map((e) => canonicalEdgeKey(e.source, e.target, e.relation)),
  );
  const preservedEdgeTombstones: Record<string, string> = {};
  for (const [key, ts] of Object.entries(graph.edgeTombstones ?? {})) {
    if (!presentEdgeKeys.has(key)) preservedEdgeTombstones[key] = ts;
  }
  return {
    version: SCHEMA_VERSIONS.knowledgeGraph,
    updatedAt: new Date(nowMs).toISOString(),
    revision: randomUUID(),
    ...(Object.keys(preservedTombstones).length > 0 ? { tombstones: preservedTombstones } : {}),
    ...(Object.keys(preservedEdgeTombstones).length > 0
      ? { edgeTombstones: preservedEdgeTombstones }
      : {}),
    nodes: nextNodes.map((node) => ({
      ...node,
      fsrs: ensureNodeFsrs(node, nowMs),
    })),
    edges: nextEdges,
  };
}

async function persistJsonAndRefreshCache(
  db: LocalDb,
  jsonPath: string,
  normalized: KnowledgeGraphData,
): Promise<void> {
  try {
    await writeFileAtomic(jsonPath, `${JSON.stringify(normalized, null, 2)}\n`, {
      backup: true,
    });
  } catch (err) {
    graphCache.delete(db);
    throw err;
  }
  if (readRevisionFromDb(db) === normalized.revision) {
    graphCache.set(db, {
      jsonPath,
      dataVersion: readDataVersion(db),
      revision: normalized.revision,
      jsonStat: statSignature(jsonPath),
      bakStat: statSignature(`${jsonPath}.bak`),
      graph: cloneGraph(normalized),
    });
  }
}

function getFreshGraphCache(
  db: LocalDb,
  jsonPath: string,
  bakPath: string,
): GraphCacheEntry | null {
  const cached = graphCache.get(db);
  if (!cached || cached.jsonPath !== jsonPath) return null;
  if (cached.dataVersion !== readDataVersion(db)) return null;
  if (cached.revision !== readRevisionFromDb(db)) return null;
  if (!sameStat(cached.jsonStat, statSignature(jsonPath))) return null;
  if (!sameStat(cached.bakStat, statSignature(bakPath))) return null;
  return cached;
}

/**
 * Loads the authoritative knowledge graph from SQLite, lazily importing legacy
 * `~/.mellon/knowledge-graph.json` when SQLite has no graph yet (or when the
 * JSON mirror on disk is strictly newer, e.g., after an external restore).
 */
export async function loadKnowledgeGraphFromStore(): Promise<KnowledgeGraphData> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const jsonPath = graphJsonPath();
  const bakPath = `${jsonPath}.bak`;

  const cached = getFreshGraphCache(db, jsonPath, bakPath);
  if (cached) {
    return cloneGraph(cached.graph);
  }

  const jsonGraph = await loadJsonGraph(jsonPath);
  // Re-stat after loadVersionedJson in case it migrated a legacy v0 file on disk.
  const postJsonStat = statSignature(jsonPath);
  const postBakStat = statSignature(bakPath);
  const nowMs = Date.now();

  return db.transaction(() => {
    const snapshot = readGraphSnapshotFromDb(db);
    const { graph, shouldPersist } = resolveGraphWithJson(snapshot.graph, jsonGraph, nowMs);
    if (shouldPersist) {
      writeGraphToDb(db, graph, nowMs, snapshot);
      return graph;
    }
    graphCache.set(db, {
      jsonPath,
      dataVersion: readDataVersion(db),
      revision: snapshot.graph?.revision,
      jsonStat: postJsonStat,
      bakStat: postBakStat,
      graph: cloneGraph(graph),
    });
    return graph;
  });
}

/**
 * Persists the knowledge graph to SQLite + atomic JSON mirror.
 * By default reconciles against the current authoritative SQLite state so
 * concurrent saves from another window (e.g., micro-drill vs. workspace) never
 * silently overwrite newer FSRS review state.
 */
export async function saveKnowledgeGraphToStore(
  graph: KnowledgeGraphData,
  options?: {
    deletedNodeIds?: readonly string[];
    deletedEdgeKeys?: readonly string[];
    replace?: boolean;
  },
): Promise<KnowledgeGraphData> {
  ensureStartupMaintenance();
  const nowMs = Date.now();
  const db = await getLocalDatabase();
  const consolidatedInput = consolidateConcepts(graph);

  const normalized = db.transaction(() => {
    const snapshot = readGraphSnapshotFromDb(db);
    const current = snapshot.graph;
    const baseGraph =
      current && !options?.replace
        ? reconcileKnowledgeGraphs(
            consolidateConcepts(current),
            consolidatedInput,
            options?.deletedNodeIds ?? [],
            nowMs,
            options?.deletedEdgeKeys ?? [],
          )
        : {
            version: SCHEMA_VERSIONS.knowledgeGraph,
            updatedAt: new Date(nowMs).toISOString(),
            nodes: Array.isArray(consolidatedInput.nodes) ? consolidatedInput.nodes : [],
            edges: Array.isArray(consolidatedInput.edges) ? consolidatedInput.edges : [],
            tombstones: consolidatedInput.tombstones ?? current?.tombstones,
          };

    const next = normalizeForStore(baseGraph, nowMs);
    writeGraphToDb(db, next, nowMs, snapshot);
    return next;
  });

  await persistJsonAndRefreshCache(db, graphJsonPath(), normalized);
  return normalized;
}

/**
 * Seeds a concept if absent (after consolidating legacy synonyms) and grades it
 * in a single atomic SQLite transaction + single atomic JSON mirror write so
 * `knowledge-graph.json.bak` preserves the pre-flight graph.
 */
export async function seedAndGradeConceptInStore(input: {
  conceptId: string;
  seed: {
    label: string;
    summary: string;
    mastery: MasteryLevel;
    trackId: string;
    turnId: string;
    mode: LearningMode;
    projectId?: string;
  };
  grade: {
    rating: FsrsRating;
    verifiedTransfer?: boolean;
    note?: string;
    confidence?: 1 | 2 | 3 | 4;
  };
}): Promise<{
  graph: KnowledgeGraphData;
  updatedNode: ConceptNode | null;
  knockedOutIds: string[];
  propagatedIds: string[];
}> {
  ensureStartupMaintenance();
  const nowMs = Date.now();
  const db = await getLocalDatabase();
  const jsonPath = graphJsonPath();
  const jsonGraph = await loadJsonGraph(jsonPath);

  const outcome = db.transaction(() => {
    const snapshot = readGraphSnapshotFromDb(db);
    const { graph: current } = resolveGraphWithJson(snapshot.graph, jsonGraph, nowMs);
    let working = consolidateConcepts(current);

    if (!working.nodes.some((n) => n.id === input.conceptId)) {
      working = mergeConceptsIntoGraph(
        working,
        {
          concepts: [
            {
              label: input.seed.label,
              summary: input.seed.summary,
              mastery: input.seed.mastery,
            },
          ],
          edges: [],
        },
        {
          trackId: input.seed.trackId,
          turnId: input.seed.turnId,
          mode: input.seed.mode,
          projectId: input.seed.projectId,
          nowMs,
        },
      );
    }

    const graded = gradeConceptInGraph(working, {
      conceptId: input.conceptId,
      rating: input.grade.rating,
      verifiedTransfer: input.grade.verifiedTransfer,
      nowMs,
      note: input.grade.note,
      confidence: input.grade.confidence,
    });
    if (!graded.updatedNode) {
      return { graded, normalized: null as KnowledgeGraphData | null };
    }

    const normalized = normalizeForStore(graded.graph, nowMs, working.tombstones);
    writeGraphToDb(db, normalized, nowMs, snapshot);
    return { graded, normalized };
  });

  if (!outcome.normalized) return outcome.graded;
  await persistJsonAndRefreshCache(db, jsonPath, outcome.normalized);
  return {
    ...outcome.graded,
    graph: outcome.normalized,
  };
}

/**
 * Grades a concept via FSRS + FIRe propagation and persists both stores.
 */
export async function gradeConceptInStore(input: {
  conceptId: string;
  rating: FsrsRating;
  verifiedTransfer?: boolean;
  projectId?: string;
  note?: string;
  confidence?: 1 | 2 | 3 | 4;
  usedHint?: boolean;
}): Promise<{
  graph: KnowledgeGraphData;
  updatedNode: ConceptNode | null;
  knockedOutIds: string[];
  propagatedIds: string[];
}> {
  ensureStartupMaintenance();
  const nowMs = Date.now();
  const db = await getLocalDatabase();
  const jsonPath = graphJsonPath();
  const jsonGraph = getFreshGraphCache(db, jsonPath, `${jsonPath}.bak`)
    ? null
    : await loadJsonGraph(jsonPath);

  const outcome = db.transaction(() => {
    const snapshot = readGraphSnapshotFromDb(db);
    const { graph: current } = resolveGraphWithJson(snapshot.graph, jsonGraph, nowMs);
    const graded = gradeConceptInGraph(current, {
      conceptId: input.conceptId,
      rating: input.rating,
      verifiedTransfer: input.verifiedTransfer,
      projectId: input.projectId,
      nowMs,
      note: input.note,
      confidence: input.confidence,
      usedHint: input.usedHint,
    });
    if (!graded.updatedNode) {
      return { graded, normalized: null as KnowledgeGraphData | null };
    }

    // Consolidate after grading so legacy synonym IDs (e.g. "key-value-cache") still grade.
    const consolidated = consolidateConcepts(graded.graph);
    const normalized = normalizeForStore(consolidated, nowMs, current.tombstones);
    writeGraphToDb(db, normalized, nowMs, snapshot);
    return { graded, normalized };
  });

  if (!outcome.normalized) return outcome.graded;
  await persistJsonAndRefreshCache(db, jsonPath, outcome.normalized);
  return {
    ...outcome.graded,
    graph: outcome.normalized,
  };
}

// Stay below SQLite's legacy 999-variable limit on either driver.
const STUDY_TRACK_BATCH_SIZE = 500;

// Run on graph hydration, not on the per-prompt memory read.
export async function loadStudyGraph() {
  const db = await getLocalDatabase();
  const startVersion = readDataVersion(db);
  const startEpoch = db.turnsWriteEpoch;
  const graph = await loadKnowledgeGraphFromStore();
  const graphRevision = graph.revision;
  const canCache = !db.inTransaction && (db.kind === "sql.js" || startVersion !== null);

  let unassessedDigest: string | undefined;
  if (canCache && graphRevision !== undefined) {
    const cached = studyGraphCache.get(db);
    if (cached?.dataVersion === startVersion && cached.turnsWriteEpoch === startEpoch) {
      if (
        cached.graphRevision === graphRevision &&
        readDataVersion(db) === startVersion &&
        db.turnsWriteEpoch === startEpoch
      ) {
        return graph;
      }

      if (cached.graphRevision !== graphRevision && cached.unassessedDigest !== undefined) {
        unassessedDigest = unassessedEvidenceDigest(graph);
        if (
          unassessedDigest === cached.unassessedDigest &&
          !needsConceptConsolidation(graph) &&
          readDataVersion(db) === startVersion &&
          db.turnsWriteEpoch === startEpoch
        ) {
          studyGraphCache.set(db, { ...cached, graphRevision });
          return graph;
        }
      }
    }
  }

  const tracks: Record<string, HarnessTurn[]> = Object.create(null);
  const candidates = new Set(graph.nodes.flatMap((node) =>
    node.evidence.filter((evidence) => !evidence.outcome).map((evidence) => evidence.trackId),
  ));

  const addTurn = (id: string, data: string) => {
    try {
      const turn = JSON.parse(data);
      if (typeof turn?.prompt === "string" && typeof turn.answerMarkdown === "string") {
        (tracks[id] ??= []).push(turn);
      }
    } catch {
      // Leave invalid persisted records untouched.
    }
  };

  const batch: string[] = [];
  const readBatch = () => {
    if (batch.length === 0) return;
    const placeholders = batch.map(() => "?").join(", ");
    // Only fetch tracks containing 'outcome', keeping all turns (and rowid tie-break)
    // for those tracks. Bind `batch` once inside the subquery to stay under SQLite's 999-var limit.
    const rows = db.all<{ track_id: string; data: string }>(
      `SELECT track_id, data FROM turns
       WHERE track_id IN (
         SELECT DISTINCT track_id FROM turns
         WHERE track_id IN (${placeholders}) AND instr(data, 'outcome') > 0
       )
       ORDER BY track_id, seq, rowid`,
      batch,
    );
    for (const row of rows) addTurn(row.track_id, row.data);
    batch.length = 0;
  };

  for (const id of candidates) {
    if (typeof id === "string" && !id.includes("\0") && id.isWellFormed()) {
      batch.push(id);
      if (batch.length === STUDY_TRACK_BATCH_SIZE) readBatch();
      continue;
    }

    // Keep the original lookup and evidence key for IDs that cannot round-trip.
    readBatch();
    const rows = db.all<{ data: string }>(
      `SELECT data FROM turns
       WHERE track_id = ? AND EXISTS (
         SELECT 1 FROM turns t2 WHERE t2.track_id = ? AND instr(t2.data, 'outcome') > 0
       )
       ORDER BY seq`,
      [id, id],
    );
    for (const row of rows) addTurn(id, row.data);
  }
  readBatch();

  const next = consolidateConcepts(recoverAssessments(graph, tracks));
  if (next === graph) {
    if (
      canCache &&
      graphRevision !== undefined &&
      !db.inTransaction &&
      readDataVersion(db) === startVersion &&
      db.turnsWriteEpoch === startEpoch
    ) {
      studyGraphCache.set(db, {
        dataVersion: startVersion,
        turnsWriteEpoch: startEpoch,
        graphRevision,
        unassessedDigest: unassessedDigest ?? unassessedEvidenceDigest(graph),
      });
    }
    return graph;
  }
  return saveKnowledgeGraphToStore(next);
}
