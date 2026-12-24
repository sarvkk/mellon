import { ensureStartupMaintenance } from "./backup";
import { getLocalDatabase } from "./local-db";
import {
  BUILT_IN_STUDY_PACKS,
  mellonStudyPackSchema,
  type MellonStudyPack,
} from "./study-packs";

export interface StoredStudyPack extends MellonStudyPack {
  builtIn: boolean;
  installedAt?: string;
}

export async function listStudyPacksFromStore(): Promise<StoredStudyPack[]> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const rows = db.all<{ id: string; data: string; installed_at: string }>(
    "SELECT id, data, installed_at FROM study_packs ORDER BY installed_at DESC",
  );

  const custom: StoredStudyPack[] = [];
  const customIds = new Set<string>();
  for (const row of rows) {
    try {
      const parsed = mellonStudyPackSchema.safeParse(JSON.parse(row.data));
      if (parsed.success) {
        customIds.add(parsed.data.id);
        custom.push({ ...parsed.data, builtIn: false, installedAt: row.installed_at });
      }
    } catch {
      // skip invalid pack row
    }
  }

  const builtIns: StoredStudyPack[] = BUILT_IN_STUDY_PACKS.filter((p) => !customIds.has(p.id)).map(
    (p) => ({ ...p, builtIn: true }),
  );
  return [...custom, ...builtIns];
}

export async function saveStudyPackToStore(pack: MellonStudyPack): Promise<StoredStudyPack> {
  ensureStartupMaintenance();
  const validated = mellonStudyPackSchema.parse(pack);
  const installedAt = new Date().toISOString();
  const db = await getLocalDatabase();
  db.run(
    `INSERT INTO study_packs (id, title, kind, data, installed_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       kind = excluded.kind,
       data = excluded.data,
       installed_at = excluded.installed_at`,
    [validated.id, validated.title, validated.kind, JSON.stringify(validated), installedAt],
  );
  db.persist();
  return { ...validated, builtIn: false, installedAt };
}

export async function deleteStudyPackFromStore(id: string): Promise<boolean> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const existing = db.get<{ id: string }>("SELECT id FROM study_packs WHERE id = ?", [id]);
  if (!existing) return false;
  db.run("DELETE FROM study_packs WHERE id = ?", [id]);
  db.persist();
  return true;
}
