import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeLocalDatabase } from "@/lib/local-db";

export async function withTempEnv<T>(fn: (tmp: string) => Promise<T> | T): Promise<T> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-test-"));
  const prevHome = process.env.MELLON_HOME;
  const prevDb = process.env.MELLON_DB_PATH;
  process.env.MELLON_HOME = tmp;
  process.env.MELLON_DB_PATH = path.join(tmp, "mellon.db");
  try {
    return await fn(tmp);
  } finally {
    closeLocalDatabase();
    if (prevHome === undefined) delete process.env.MELLON_HOME;
    else process.env.MELLON_HOME = prevHome;
    if (prevDb === undefined) delete process.env.MELLON_DB_PATH;
    else process.env.MELLON_DB_PATH = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
