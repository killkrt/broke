import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Crypto-assets (Bitcoin bought on Trade Republic) are a type of asset of their own. Widening the
// CHECK on `assets.type` changes no stored row, so the table's text is edited in place (D33).
const BEFORE = "check (type in ('stock', 'etf', 'etc_etn', 'bond'))";
const AFTER = "check (type in ('stock', 'etf', 'etc_etn', 'bond', 'crypto'))";

async function replaceCheck(db: Kysely<unknown>, from: string, to: string): Promise<void> {
  const table = await sql<{ sql: string }>`select sql from sqlite_schema
    where type = 'table' and name = 'assets'`.execute(db);
  // Already as wanted (a copy brought back to an older migration by hand): nothing to edit.
  if (table.rows[0]?.sql.includes(to)) return;
  const version = (await sql<{ schema_version: number }>`pragma schema_version`.execute(db)).rows[0]
    ?.schema_version;
  if (version === undefined) throw new Error("schema_version not readable");
  await sql`pragma writable_schema = ON`.execute(db);
  try {
    const result = await sql`update sqlite_schema set sql = replace(sql, ${from}, ${to})
      where type = 'table' and name = 'assets' and instr(sql, ${from}) > 0`.execute(db);
    if (result.numAffectedRows !== 1n) throw new Error("assets: type check not found");
    await sql.raw(`pragma schema_version = ${version + 1}`).execute(db);
  } finally {
    await sql`pragma writable_schema = OFF`.execute(db);
  }
  const check = await sql<{ integrity_check: string }>`pragma integrity_check`.execute(db);
  if (check.rows[0]?.integrity_check !== "ok") throw new Error("integrity check failed");
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await replaceCheck(db, BEFORE, AFTER);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from assets where type = 'crypto'`.execute(db);
  await replaceCheck(db, AFTER, BEFORE);
}
