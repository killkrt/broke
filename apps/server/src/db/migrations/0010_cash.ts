import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Cash accounts and goals (domain.md "Cash accounts and goals"). Every row carries its owner, and the
// foreign keys go through (owner_id, id), so a transfer or a lock can never join two owners' rows.

/** Decimal columns have no type, as in 0002: a number bound by mistake fails the typeof check. */
const DECIMAL = "/* decimal */";

/** SQL condition: `column` holds a decimal string (`-?\d+(\.\d+)?`). Same as 0002. */
function decimal(column: string): string {
  return `(typeof(${column}) = 'text'
    and (${column} glob '[0-9]*' or ${column} glob '-[0-9]*')
    and substr(${column}, case when ${column} glob '-*' then 2 else 1 end) not glob '*[^0-9.]*'
    and ${column} not glob '*.*.*'
    and ${column} not glob '*.')`;
}

/** A decimal string other than zero, of either sign. */
function nonZero(column: string): string {
  return `(${decimal(column)} and ${column} glob '*[1-9]*')`;
}

function positive(column: string): string {
  return `(${nonZero(column)} and ${column} not glob '-*')`;
}

function calendarDate(column: string): string {
  return `(${column} glob '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]')`;
}

const statements = [
  `create table cash_accounts (
    id integer primary key,
    owner_id integer not null references users (id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 80),
    created_at text not null,
    unique (owner_id, name),
    unique (owner_id, id)
  )`,
  // amount: the signed difference of a correction (never 0, which is not recorded), the positive
  // amount of a transfer from account_id to to_account_id.
  `create table cash_movements (
    id integer primary key,
    owner_id integer not null,
    type text not null check (type in ('correction', 'transfer')),
    date text not null check ${calendarDate("date")},
    amount ${DECIMAL} not null check ${nonZero("amount")},
    account_id integer not null,
    to_account_id integer,
    note text,
    created_at text not null,
    updated_at text not null,
    foreign key (owner_id, account_id) references cash_accounts (owner_id, id) on delete restrict,
    foreign key (owner_id, to_account_id) references cash_accounts (owner_id, id) on delete restrict,
    check ((type = 'correction' and to_account_id is null)
      or (type = 'transfer' and to_account_id is not null and to_account_id <> account_id
        and ${positive("amount")}))
  )`,
  "create index cash_movements_account on cash_movements (account_id, date)",
  "create index cash_movements_to_account on cash_movements (to_account_id) where to_account_id is not null",
  `create table goals (
    id integer primary key,
    owner_id integer not null references users (id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 80),
    target ${DECIMAL} check (target is null or ${positive("target")}),
    created_at text not null,
    unique (owner_id, name),
    unique (owner_id, id)
  )`,
  // The current amount set aside for a goal on an account; no history (domain.md).
  `create table cash_locks (
    owner_id integer not null,
    goal_id integer not null,
    account_id integer not null,
    amount ${DECIMAL} not null check ${positive("amount")},
    primary key (goal_id, account_id),
    foreign key (owner_id, goal_id) references goals (owner_id, id) on delete cascade,
    foreign key (owner_id, account_id) references cash_accounts (owner_id, id) on delete cascade
  ) without rowid`,
  "create index cash_locks_account on cash_locks (account_id)",
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) {
    await sql.raw(statement).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of ["cash_locks", "goals", "cash_movements", "cash_accounts"]) {
    await db.schema.dropTable(table).execute();
  }
}
