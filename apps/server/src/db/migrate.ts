import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import { allowSchemaEdits, type Db } from "./database.ts";
import * as m0001 from "./migrations/0001_init.ts";
import * as m0002 from "./migrations/0002_core.ts";
import * as m0003 from "./migrations/0003_asset_binding_unique.ts";
import * as m0004 from "./migrations/0004_redemption_dismissals.ts";
import * as m0005 from "./migrations/0005_asset_countries.ts";
import * as m0006 from "./migrations/0006_benchmark.ts";
import * as m0007 from "./migrations/0007_portfolio_benchmark.ts";
import * as m0008 from "./migrations/0008_import.ts";
import * as m0009 from "./migrations/0009_portfolio_position.ts";
import * as m0010 from "./migrations/0010_cash.ts";
import * as m0011 from "./migrations/0011_crypto.ts";
import * as m0012 from "./migrations/0012_user_language.ts";
import * as m0013 from "./migrations/0013_plans.ts";
import * as m0014 from "./migrations/0014_risk_free.ts";
import * as m0015 from "./migrations/0015_composition.ts";
import * as m0016 from "./migrations/0016_class_choices.ts";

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
  "0009_portfolio_position": m0009,
  "0010_cash": m0010,
  "0011_crypto": m0011,
  "0012_user_language": m0012,
  "0013_plans": m0013,
  "0014_risk_free": m0014,
  "0015_composition": m0015,
  "0016_class_choices": m0016,
};

export const latestMigration = Object.keys(migrations).at(-1) ?? "";

/** Runs all pending migrations in one transaction: either all apply or none does. */
export async function migrateToLatest(
  db: Db,
  list: Record<string, Migration> = migrations,
): Promise<void> {
  const provider: MigrationProvider = { getMigrations: async () => list };
  const migrator = new Migrator({ db, provider });
  allowSchemaEdits(db, true);
  let outcome: Awaited<ReturnType<typeof migrator.migrateToLatest>>;
  try {
    outcome = await migrator.migrateToLatest();
  } finally {
    allowSchemaEdits(db, false);
  }
  const { error, results } = outcome;
  const failed = results?.find((r) => r.status === "Error");
  if (error || failed) {
    throw new Error(`Migration failed${failed ? ` at ${failed.migrationName}` : ""}`, {
      cause: error,
    });
  }
}
