import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Country weights of each asset (D18) and when they were last asked for.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create table asset_profiles (
    asset_id integer primary key references assets (id) on delete cascade,
    as_of text check (as_of is null or as_of glob '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
    fetched_at text not null
  )`.execute(db);
  await sql`create table asset_countries (
    asset_id integer not null references assets (id) on delete cascade,
    country text not null check (country glob '[A-Z][A-Z]'),
    percent /* decimal */ not null check (typeof(percent) = 'text'
      and percent glob '[0-9]*' and percent not glob '*[^0-9.]*'
      and percent not glob '*.*.*' and percent not glob '*.'),
    primary key (asset_id, country)
  ) without rowid`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table asset_countries`.execute(db);
  await sql`drop table asset_profiles`.execute(db);
}
