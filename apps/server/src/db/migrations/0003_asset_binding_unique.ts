import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// A provider listing is one shared asset: creating it again returns the existing one.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create unique index assets_shared_binding on assets (price_provider, price_key) where owner_id is null`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index assets_shared_binding`.execute(db);
}
