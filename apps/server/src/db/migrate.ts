import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import type { Db } from "./database.ts";
import * as m0001 from "./migrations/0001_init.ts";
import * as m0002 from "./migrations/0002_core.ts";
import * as m0003 from "./migrations/0003_asset_binding_unique.ts";
import * as m0004 from "./migrations/0004_redemption_dismissals.ts";
import * as m0005 from "./migrations/0005_asset_countries.ts";
import * as m0006 from "./migrations/0006_benchmark.ts";
import * as m0007 from "./migrations/0007_portfolio_benchmark.ts";
import * as m0008 from "./migrations/0008_import.ts";

/** Ordered list of every migration. Append only. */
export const migrations: Record<string, Migration> = {
  "0001_init": m0001,
  "0002_core": m0002,
  "0003_asset_binding_unique": m0003,
  "0004_redemption_dismissals": m0004,
  "0005_asset_countries": m0005,
  "0006_benchmark": m0006,
  "0007_portfolio_benchmark": m0007,
  "0008_import": m0008,
};

export const latestMigration = Object.keys(migrations).at(-1) ?? "";

/** Runs all pending migrations in one transaction: either all apply or none does. */
export async function migrateToLatest(
  db: Db,
  list: Record<string, Migration> = migrations,
): Promise<void> {
  const provider: MigrationProvider = { getMigrations: async () => list };
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  const failed = results?.find((r) => r.status === "Error");
  if (error || failed) {
    throw new Error(`Migration failed${failed ? ` at ${failed.migrationName}` : ""}`, {
      cause: error,
    });
  }
}
