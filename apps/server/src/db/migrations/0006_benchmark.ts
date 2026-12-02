import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Indices, and securities nobody has confirmed, are only for comparison (D18); one benchmark per user.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table assets add column compare_only integer not null default 0
    check (compare_only in (0, 1))`.execute(db);
  await sql`alter table users add column benchmark_asset_id integer
    references assets (id) on delete set null`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users drop column benchmark_asset_id`.execute(db);
  await sql`alter table assets drop column compare_only`.execute(db);
}
