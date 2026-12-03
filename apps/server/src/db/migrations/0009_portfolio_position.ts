import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Portfolios are shown in an order the user chooses. Existing ones keep the order they had (by
// creation), numbered from 0 per owner.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table portfolios add column position integer not null default 0`.execute(db);
  await sql`update portfolios set position = (
    select count(*) from portfolios p
    where p.owner_id = portfolios.owner_id
      and (p.created_at < portfolios.created_at
        or (p.created_at = portfolios.created_at and p.id < portfolios.id))
  )`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table portfolios drop column position`.execute(db);
}
