import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// A generated redemption the user deleted is remembered, so it is not created again (domain.md).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create table redemption_dismissals (
    portfolio_id integer not null references portfolios (id) on delete cascade,
    asset_id integer not null references assets (id) on delete cascade,
    created_at text not null,
    primary key (portfolio_id, asset_id)
  ) without rowid`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table redemption_dismissals`.execute(db);
}
