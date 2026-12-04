import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// The risk-free rate of the statistics (domain.md "Risk and return"): the ECB's euro short-term
// rate, percent per year, one row per day it was published. Reference data, shared by every user.

/** Decimal columns have no type, as in 0002: a number bound by mistake fails the typeof check. */
const DECIMAL = "/* decimal */";

/** SQL condition: `column` holds a decimal string (`-?\d+(\.\d+)?`). Same as 0002; it may be negative. */
function decimal(column: string): string {
  return `(typeof(${column}) = 'text'
    and (${column} glob '[0-9]*' or ${column} glob '-[0-9]*')
    and substr(${column}, case when ${column} glob '-*' then 2 else 1 end) not glob '*[^0-9.]*'
    and ${column} not glob '*.*.*'
    and ${column} not glob '*.')`;
}

function calendarDate(column: string): string {
  return `(${column} glob '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]')`;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `create table risk_free_rates (
        date text primary key check ${calendarDate("date")},
        rate ${DECIMAL} not null check ${decimal("rate")}
      ) without rowid`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table risk_free_rates`.execute(db);
}
