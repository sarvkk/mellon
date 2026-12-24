import { randomUUID } from "node:crypto";
import { ensureStartupMaintenance } from "./backup";
import { getLocalDatabase } from "./local-db";

export type QuickCaptureStatus = "inbox" | "promoted" | "archived";

export interface QuickCaptureItem {
  id: string;
  text: string;
  sourceTitle?: string;
  sourceUrl?: string;
  projectId?: string;
  status: QuickCaptureStatus;
  createdAt: string;
}

export async function listQuickCaptures(
  status?: QuickCaptureStatus | "all",
  limit = 50,
): Promise<QuickCaptureItem[]> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const capped = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows =
    !status || status === "all"
      ? db.all<{
          id: string;
          text: string;
          source_title: string | null;
          source_url: string | null;
          project_id: string | null;
          status: string;
          created_at: string;
        }>("SELECT * FROM quick_captures ORDER BY created_at DESC LIMIT ?", [capped])
      : db.all<{
          id: string;
          text: string;
          source_title: string | null;
          source_url: string | null;
          project_id: string | null;
          status: string;
          created_at: string;
        }>("SELECT * FROM quick_captures WHERE status = ? ORDER BY created_at DESC LIMIT ?", [
          status,
          capped,
        ]);

  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    sourceTitle: row.source_title ?? undefined,
    sourceUrl: row.source_url ?? undefined,
    projectId: row.project_id ?? undefined,
    status:
      row.status === "promoted" || row.status === "archived" ? row.status : "inbox",
    createdAt: row.created_at,
  }));
}

export async function createQuickCapture(input: {
  text: string;
  sourceTitle?: string;
  sourceUrl?: string;
  projectId?: string;
}): Promise<QuickCaptureItem> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const item: QuickCaptureItem = {
    id: `cap-${randomUUID().slice(0, 12)}`,
    text: input.text.trim().slice(0, 8000),
    sourceTitle: input.sourceTitle?.trim().slice(0, 200) || undefined,
    sourceUrl: input.sourceUrl?.trim().slice(0, 1000) || undefined,
    projectId: input.projectId?.trim().slice(0, 128) || undefined,
    status: "inbox",
    createdAt: new Date().toISOString(),
  };
  db.run(
    `INSERT INTO quick_captures (id, text, source_title, source_url, project_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.text,
      item.sourceTitle ?? null,
      item.sourceUrl ?? null,
      item.projectId ?? null,
      item.status,
      item.createdAt,
    ],
  );
  db.persist();
  return item;
}

export async function updateQuickCaptureStatus(
  id: string,
  status: QuickCaptureStatus,
): Promise<boolean> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const existing = db.get<{ id: string }>("SELECT id FROM quick_captures WHERE id = ?", [id]);
  if (!existing) return false;
  db.run("UPDATE quick_captures SET status = ? WHERE id = ?", [status, id]);
  db.persist();
  return true;
}

export async function deleteQuickCapture(id: string): Promise<boolean> {
  ensureStartupMaintenance();
  const db = await getLocalDatabase();
  const existing = db.get<{ id: string }>("SELECT id FROM quick_captures WHERE id = ?", [id]);
  if (!existing) return false;
  db.run("DELETE FROM quick_captures WHERE id = ?", [id]);
  db.persist();
  return true;
}
