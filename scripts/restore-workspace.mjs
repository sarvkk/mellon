import { register } from "node:module";
import path from "node:path";

const [database, backup] = process.argv.slice(2);
if (!database || !backup) {
  console.error("Close Mellon, then run pnpm restore:workspace <database path> <backup path>.");
  process.exitCode = 2;
} else {
  register("./ts-test-loader.mjs", import.meta.url);
  const { restoreWorkspaceDatabase } = await import("../src/lib/local-db.ts");
  try {
    const preserved = await restoreWorkspaceDatabase(path.resolve(database), path.resolve(backup));
    console.log(`Workspace restored. Previous database preserved at ${preserved}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
