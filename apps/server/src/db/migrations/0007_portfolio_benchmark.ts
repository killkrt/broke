import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Each portfolio has its own benchmark; the one of the user is now that of the Total. What was
// chosen so far was shown on every portfolio, so every portfolio keeps it.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table portfolios add column benchmark_asset_id integer
    references assets (id) on delete set null`.execute(db);
  await sql`update portfolios set benchmark_asset_id =
    (select benchmark_asset_id from users where users.id = portfolios.owner_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table portfolios drop column benchmark_asset_id`.execute(db);
}
