import { backupFile } from "./backup";
import { readJsonWithBackupFallback, writeFileAtomic } from "./fs-atomic";

export const SCHEMA_VERSIONS = {
  tracks: 1,
  projects: 1,
  profile: 1,
  knowledgeGraph: 1,
  usage: 1,
} as const;

export type SchemaKind = keyof typeof SCHEMA_VERSIONS;

export class UnsupportedSchemaVersionError extends Error {
  readonly kind: SchemaKind;
  readonly foundVersion: number;
  readonly supportedVersion: number;

  constructor(kind: SchemaKind, foundVersion: number, supportedVersion: number) {
    super(
      `Unsupported ${kind} schema version ${foundVersion} (this build supports up to v${supportedVersion}). Update Mellon or restore a backup.`,
    );
    this.name = "UnsupportedSchemaVersionError";
    this.kind = kind;
    this.foundVersion = foundVersion;
    this.supportedVersion = supportedVersion;
  }
}

type JsonRecord = Record<string, unknown>;
type Migration = (doc: JsonRecord) => JsonRecord;

/**
 * Sequential migrations keyed by the target version. A document with no
 * `version` field is treated as legacy v0 and walked up to the current schema.
 */
const MIGRATIONS: Record<SchemaKind, Record<number, Migration>> = {
  tracks: {
    1: (doc) => ({
      ...doc,
      sessions: Array.isArray(doc.sessions) ? doc.sessions : [],
      turnsByTrack:
        doc.turnsByTrack && typeof doc.turnsByTrack === "object" ? doc.turnsByTrack : {},
      updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : new Date().toISOString(),
    }),
  },
  projects: {
    1: (doc) => ({
      ...doc,
      paths: Array.isArray(doc.paths)
        ? doc.paths.filter((p): p is string => typeof p === "string" && p.length > 0)
        : [],
      updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : new Date().toISOString(),
    }),
  },
  profile: {
    1: (doc) => ({ ...doc }),
  },
  knowledgeGraph: {
    1: (doc) => ({
      ...doc,
      nodes: Array.isArray(doc.nodes) ? doc.nodes : [],
      edges: Array.isArray(doc.edges) ? doc.edges : [],
    }),
  },
  usage: {
    1: (doc) => ({ ...doc }),
  },
};

export interface MigrateResult<T> {
  document: T;
  fromVersion: number;
  toVersion: number;
  migrated: boolean;
}

export function readDocumentVersion(raw: unknown): number {
  if (!raw || typeof raw !== "object") return 0;
  const version = (raw as JsonRecord).version;
  if (typeof version === "number" && Number.isFinite(version) && version >= 0) {
    return Math.floor(version);
  }
  return 0;
}

/**
 * Pure schema normalization/migration. Does not touch disk; callers decide
 * whether to back up and persist the returned document.
 */
export function migrateDocument<T extends object>(
  kind: SchemaKind,
  raw: unknown,
  migrationsOverride?: Record<number, Migration>,
): MigrateResult<T> {
  const currentVersion = SCHEMA_VERSIONS[kind];
  const doc: JsonRecord = raw && typeof raw === "object" ? { ...(raw as JsonRecord) } : {};
  const fromVersion = readDocumentVersion(doc);
  if (fromVersion > currentVersion) {
    throw new UnsupportedSchemaVersionError(kind, fromVersion, currentVersion);
  }

  let version = fromVersion;
  const migrations = migrationsOverride ?? MIGRATIONS[kind];
  while (version < currentVersion) {
    const next = version + 1;
    const migrate = migrations[next];
    const nextDoc = migrate ? migrate(doc) : doc;
    Object.assign(doc, nextDoc);
    version = next;
  }
  doc.version = currentVersion;
  return {
    document: doc as unknown as T,
    fromVersion,
    toVersion: currentVersion,
    migrated: fromVersion !== currentVersion,
  };
}

function migrationLabel(fromVersion: number): string {
  return fromVersion === 0 ? "pre-migrate-legacy" : `pre-migrate-v${fromVersion}`;
}

export async function loadVersionedJson<T extends object>(
  filePath: string,
  kind: SchemaKind,
  migrationsOverride?: Record<number, Migration>,
): Promise<T | null> {
  const raw = readJsonWithBackupFallback<unknown>(filePath);
  if (raw === null || raw === undefined) return null;
  const result = migrateDocument<T>(kind, raw, migrationsOverride);
  if (result.migrated) {
    backupFile(filePath, migrationLabel(result.fromVersion));
    await writeFileAtomic(filePath, `${JSON.stringify(result.document, null, 2)}\n`, {
      backup: true,
    });
  }
  return result.document;
}

export function versionedJsonString(kind: SchemaKind, document: object): string {
  const payload = { ...document, version: SCHEMA_VERSIONS[kind] };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function schemaErrorResponseMessage(err: unknown): string | null {
  if (err instanceof UnsupportedSchemaVersionError) return err.message;
  return null;
}
