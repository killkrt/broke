import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// The language of the interface each account chooses (D34); null follows the device.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users add column language text check (language in ('it', 'en'))`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users drop column language`.execute(db);
}
