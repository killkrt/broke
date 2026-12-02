import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// CSV import (domain.md): the key that recognises a row already imported, the security the user
// chose for an identifier of a file, the mappings saved per broker.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table movements add column import_key text`.execute(db);
  await sql`create index movements_import_key on movements (import_key)
    where import_key is not null`.execute(db);
  await sql`create table import_aliases (
    owner_id integer not null references users (id) on delete cascade,
    security_key text not null,
    asset_id integer not null references assets (id) on delete cascade,
    primary key (owner_id, security_key)
  ) strict`.execute(db);
  await sql`create table import_presets (
    id integer primary key autoincrement,
    owner_id integer not null references users (id) on delete cascade,
    name text not null,
    broker text,
    mapping text not null,
    updated_at text not null,
    unique (owner_id, name)
  ) strict`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table import_presets`.execute(db);
  await sql`drop table import_aliases`.execute(db);
  await sql`drop index movements_import_key`.execute(db);
  await sql`alter table movements drop column import_key`.execute(db);
}
