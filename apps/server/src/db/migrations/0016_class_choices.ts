import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// The class a user chose by hand for a security (domain.md, Allocation, Class): one row per user
// and asset, the user's own even on a shared asset (D15 untouched); gone with either.

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create table asset_class_choices (
    owner_id integer not null references users (id) on delete cascade,
    asset_id integer not null references assets (id) on delete cascade,
    class text not null check (class in ('equity', 'bond', 'commodity', 'crypto', 'cash', 'other')),
    primary key (owner_id, asset_id)
  ) without rowid`.execute(db);
  await sql`create index asset_class_choices_asset on asset_class_choices (asset_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table asset_class_choices`.execute(db);
}
