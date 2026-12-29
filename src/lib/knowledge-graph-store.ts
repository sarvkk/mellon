import { recoverAssessments } from "./recover-assessments";
import type { HarnessTurn } from "./acp/protocol";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ensureStartupMaintenance, getMellonHome } from "./backup";
import { writeFileAtomic } from "./fs-atomic";
import {
  EMPTY_KNOWLEDGE_GRAPH,
  consolidateConcepts,
  ensureNodeFsrs,
  getNodePrimaryPrompt,
  gradeConceptInGraph,
  reconcileKnowledgeGraphs,
  type ConceptEdge,
  type ConceptNode,
  type FsrsRating,
  type KnowledgeGraphData,
} from "./knowledge-graph";
import { getLocalDatabase, type LocalDb } from "./local-db";
import { SCHEMA_VERSIONS, loadVersionedJson } from "./store-schema";

const GRAPH_META_KEYS = [
  "knowledge_graph_updated_at",
  "knowledge_graph_revision",
  "knowledge_graph_tombstones",
] as const;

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

const graphCache = new WeakMap<LocalDb, GraphCacheEntry>();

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
} {
  const rows = db.all<{ key: string; value: string }>(
    "SELECT key, value FROM app_state WHERE key IN (?, ?, ?)",
    [...GRAPH_META_KEYS],
  );
  let rawUpdatedAt: string | undefined;
  let rawRevision: string | undefined;
  let rawTombstones: string | undefined;
  for (const row of rows) {
    if (row.key === "knowledge_graph_updated_at") rawUpdatedAt = row.value;
    else if (row.key === "knowledge_graph_revision") rawRevision = row.value;
    else if (row.key === "knowledge_graph_tombstones") rawTombstones = row.value;
  }
  return {
    updatedAt: parseMetaString(rawUpdatedAt),
    revision: parseMetaString(rawRevision),
    tombstones: parseTombstones(rawTombstones),
  };
}

function readGraphFromDb(db: LocalDb): KnowledgeGraphData | null {
  const conceptRows = db.all<{ data: string }>("SELECT data FROM knowledge_concepts");
  const edgeRows = db.all<{ data: string }>("SELECT data FROM knowledge_edges");
  const { updatedAt, revision, tombstones } = readGraphMeta(db);
  if (conceptRows.length === 0 && edgeRows.length === 0 && !updatedAt && !tombstones) {
    return null;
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
    version: 1,
    updatedAt: updatedAt ?? "",
    revision,
    ...(tombstones ? { tombstones } : {}),
    nodes,
    edges,
  };
}

function writeGraphToDb(
  db: LocalDb,
  graph: KnowledgeGraphData,
): void {
  graphCache.delete(db);
  const nowMs = Date.now();
  const updatedAt = graph.updatedAt || new Date(nowMs).toISOString();
  const revision = graph.revision || randomUUID();
  try {
    db.transaction(() => {
    db.run("DELETE FROM knowledge_concepts");
    db.run("DELETE FROM knowledge_edges");
    db.run("DELETE FROM recall_prompts");

    for (const node of graph.nodes) {
      const fsrs = ensureNodeFsrs(node, nowMs);
      const normalizedNode: ConceptNode = { ...node, fsrs };
      db.run(
        `INSERT INTO knowledge_concepts
          (id, label, summary, mastery, stability, difficulty, reps, lapses, due_at, updated_at, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          node.id,
          node.label,
          node.summary ?? "",
          node.mastery,
          fsrs.stability,
          fsrs.difficulty,
          fsrs.reps,
          fsrs.lapses,
          fsrs.dueAt,
          node.updatedAt || updatedAt,
          JSON.stringify(normalizedNode),
        ],
      );

      const prompts =
        node.recallPrompts && node.recallPrompts.length > 0
          ? node.recallPrompts
          : [getNodePrimaryPrompt(node)];
      for (const p of prompts) {
        db.run(
          `INSERT OR REPLACE INTO recall_prompts
            (id, concept_id, question, hint, expected_invariant, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id,
            node.id,
            p.question,
            p.hint ?? null,
            p.expectedInvariant ?? null,
            p.source,
            p.createdAt || updatedAt,
          ],
        );
      }
    }

    for (const edge of graph.edges) {
      db.run(
        `INSERT OR REPLACE INTO knowledge_edges (source, target, relation, weight, data)
         VALUES (?, ?, ?, ?, ?)`,
        [edge.source, edge.target, edge.relation, edge.weight ?? 1, JSON.stringify(edge)],
      );
    }

    db.run(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('knowledge_graph_updated_at', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [JSON.stringify(updatedAt), updatedAt],
    );
    db.run(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('knowledge_graph_revision', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [JSON.stringify(revision), updatedAt],
    );
    db.run(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('knowledge_graph_tombstones', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [JSON.stringify(graph.tombstones ?? {}), updatedAt],
    );
  });
  } catch (err) {
    graphCache.delete(db);
    throw err;
  }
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
  const dataVersion = readDataVersion(db);
  const revision = readRevisionFromDb(db);
  const jsonStat = statSignature(jsonPath);
  const bakStat = statSignature(bakPath);

  const cached = graphCache.get(db);
  if (
    cached &&
    cached.jsonPath === jsonPath &&
    cached.dataVersion === dataVersion &&
    cached.revision === revision &&
    sameStat(cached.jsonStat, jsonStat) &&
    sameStat(cached.bakStat, bakStat)
  ) {
    return cloneGraph(cached.graph);
  }

  const fromDb = readGraphFromDb(db);
  const fromJson = await loadVersionedJson<Partial<KnowledgeGraphData>>(
    jsonPath,
    "knowledgeGraph",
  );
  // Re-stat after loadVersionedJson in case it migrated a legacy v0 file on disk.
  const postJsonStat = statSignature(jsonPath);
  const postBakStat = statSignature(bakPath);

  const jsonGraph: KnowledgeGraphData | null = fromJson
    ? {
        version: SCHEMA_VERSIONS.knowledgeGraph,
        updatedAt: typeof fromJson.updatedAt === "string" ? fromJson.updatedAt : "",
        revision: typeof fromJson.revision === "string" ? fromJson.revision : undefined,
        ...(fromJson.tombstones && typeof fromJson.tombstones === "object"
          ? { tombstones: fromJson.tombstones }
          : {}),
        nodes: Array.isArray(fromJson.nodes) ? fromJson.nodes : [],
        edges: Array.isArray(fromJson.edges) ? fromJson.edges : [],
      }
    : null;

  if (!fromDb && jsonGraph) {
    writeGraphToDb(db, jsonGraph);
    return jsonGraph;
  }

  if (fromDb && jsonGraph) {
    const dbTs = Date.parse(fromDb.updatedAt || "");
    const jsonTs = Date.parse(jsonGraph.updatedAt || "");
    if (Number.isFinite(jsonTs) && (!Number.isFinite(dbTs) || jsonTs > dbTs)) {
      const reconciled = reconcileKnowledgeGraphs(fromDb, jsonGraph, [], Date.now());
      writeGraphToDb(db, reconciled);
      return reconciled;
    }
    graphCache.set(db, {
      jsonPath,
      dataVersion,
      revision: fromDb.revision,
      jsonStat: postJsonStat,
      bakStat: postBakStat,
      graph: cloneGraph(fromDb),
    });
    return fromDb;
  }

  const resolved = fromDb ?? cloneGraph(EMPTY_KNOWLEDGE_GRAPH);
  graphCache.set(db, {
    jsonPath,
    dataVersion,
    revision: fromDb?.revision,
    jsonStat: postJsonStat,
    bakStat: postBakStat,
    graph: cloneGraph(resolved),
  });
  return resolved;
}

/**
 * Persists the knowledge graph to SQLite + atomic JSON mirror.
 * By default reconciles against the current authoritative SQLite state so
 * concurrent saves from another window (e.g., micro-drill vs. workspace) never
 * silently overwrite newer FSRS review state.
 */
export async function saveKnowledgeGraphToStore(
  graph: KnowledgeGraphData,
  options?: { deletedNodeIds?: readonly string[]; replace?: boolean },
): Promise<KnowledgeGraphData> {
  ensureStartupMaintenance();
  const nowMs = Date.now();
  const db = await getLocalDatabase();
  const current = readGraphFromDb(db);

  graph = consolidateConcepts(graph);
  const baseGraph =
    current && !options?.replace
      ? reconcileKnowledgeGraphs(consolidateConcepts(current), graph, options?.deletedNodeIds ?? [], nowMs)
      : (() => {
          const nextNodes = Array.isArray(graph.nodes) ? graph.nodes : [];
          const presentIds = new Set(nextNodes.map((n) => n.id));
          const preservedTombstones: Record<string, string> = {};
          for (const [id, ts] of Object.entries(graph.tombstones ?? current?.tombstones ?? {})) {
            if (!presentIds.has(id)) preservedTombstones[id] = ts;
          }
          return {
            version: SCHEMA_VERSIONS.knowledgeGraph,
            updatedAt: new Date(nowMs).toISOString(),
            ...(Object.keys(preservedTombstones).length > 0
              ? { tombstones: preservedTombstones }
              : {}),
            nodes: nextNodes,
            edges: Array.isArray(graph.edges) ? graph.edges : [],
          };
        })();

  const normalized: KnowledgeGraphData = {
    version: SCHEMA_VERSIONS.knowledgeGraph,
    updatedAt: new Date(nowMs).toISOString(),
    revision: randomUUID(),
    ...(baseGraph.tombstones && Object.keys(baseGraph.tombstones).length > 0
      ? { tombstones: baseGraph.tombstones }
      : {}),
    nodes: baseGraph.nodes.map((node) => ({
      ...node,
      fsrs: ensureNodeFsrs(node, nowMs),
    })),
    edges: baseGraph.edges,
  };

  const jsonPath = graphJsonPath();
  writeGraphToDb(db, normalized);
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
  return normalized;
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
}): Promise<{
  graph: KnowledgeGraphData;
  updatedNode: ConceptNode | null;
  knockedOutIds: string[];
  propagatedIds: string[];
}> {
  const current = await loadKnowledgeGraphFromStore();
  const result = gradeConceptInGraph(current, input);
  if (!result.updatedNode) return result;
  const saved = await saveKnowledgeGraphToStore(result.graph);
  return {
    ...result,
    graph: saved,
  };
}

// Stay below SQLite's legacy 999-variable limit on either driver.
const STUDY_TRACK_BATCH_SIZE = 500;

// Run on graph hydration, not on the per-prompt memory read.
export async function loadStudyGraph() {
  const graph = await loadKnowledgeGraphFromStore();
  const db = await getLocalDatabase();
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
    // The original (track_id, seq) index scan breaks sequence ties by rowid.
    const rows = db.all<{ track_id: string; data: string }>(
      `SELECT track_id, data FROM turns WHERE track_id IN (${placeholders})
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
      "SELECT data FROM turns WHERE track_id = ? ORDER BY seq",
      [id],
    );
    for (const row of rows) addTurn(id, row.data);
  }
  readBatch();

  const next = consolidateConcepts(recoverAssessments(graph, tracks));
  if (next === graph) return graph;
  return saveKnowledgeGraphToStore(next);
}
