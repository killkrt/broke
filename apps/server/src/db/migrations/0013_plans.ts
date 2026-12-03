import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// Savings plans (domain.md "Savings plan (PAC)", D36). Every row carries its owner and the foreign
// keys go through (owner_id, id) as in D32, so a plan never joins two owners' rows; a link carries
// the plan's portfolio and reaches its movement through (portfolio_id, id), so it can only link a
// movement of that portfolio. Nothing here changes an existing row.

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

function nonNegative(column: string): string {
  return `(${decimal(column)} and ${column} not glob '-*')`;
}

function positive(column: string): string {
  return `(${nonNegative(column)} and ${column} glob '*[1-9]*')`;
}

/**
 * A percentage of a plan: `0` exactly when retired, otherwise above 0 and at most 100, with at most
 * 2 decimals (domain.md: entered with up to 2 decimals).
 */
function percentage(column: string, retired: string): string {
  return `(${nonNegative(column)} and ${column} not glob '*.???*'
    and ((${retired} = 1 and ${column} = '0')
      or (${retired} = 0 and ${column} glob '*[1-9]*' and cast(${column} as numeric) <= 100)))`;
}

function calendarDate(column: string): string {
  return `(${column} glob '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]')`;
}

function month(column: string): string {
  return `(${column} glob '[0-9][0-9][0-9][0-9]-[01][0-9]')`;
}

const statements = [
  // Parent keys for the composite foreign keys below.
  "create unique index portfolios_owner_id on portfolios (owner_id, id)",
  "create unique index movements_portfolio_id on movements (portfolio_id, id)",
  // recorded_through: the last month whose asked figures are in plan_months (D36); null before the
  // first month has ended.
  `create table plans (
    id integer primary key,
    owner_id integer not null,
    portfolio_id integer not null,
    state text not null check (state in ('active', 'closed')),
    target ${DECIMAL} not null check ${positive("target")},
    target_date text not null check ${calendarDate("target_date")},
    budget ${DECIMAL} check (budget is null or ${positive("budget")}),
    created_on text not null check ${calendarDate("created_on")},
    closed_on text check (closed_on is null or ${calendarDate("closed_on")}),
    recorded_through text check (recorded_through is null or ${month("recorded_through")}),
    created_at text not null,
    updated_at text not null,
    foreign key (owner_id, portfolio_id) references portfolios (owner_id, id) on delete cascade,
    unique (owner_id, id),
    unique (owner_id, portfolio_id, id),
    check ((state = 'closed') = (closed_on is not null)),
    check (closed_on is null or closed_on >= created_on)
  )`,
  "create unique index plans_one_active on plans (portfolio_id) where state = 'active'",
  `create table plan_classes (
    id integer primary key,
    owner_id integer not null,
    plan_id integer not null,
    name text not null check (length(trim(name)) between 1 and 80),
    weight ${DECIMAL} not null,
    retired integer not null default 0 check (retired in (0, 1)),
    position integer not null,
    foreign key (owner_id, plan_id) references plans (owner_id, id) on delete cascade,
    unique (owner_id, id),
    unique (plan_id, id),
    check ${percentage("weight", "retired")}
  )`,
  "create index plan_classes_plan on plan_classes (plan_id, position)",
  `create table plan_securities (
    id integer primary key,
    owner_id integer not null,
    plan_id integer not null,
    class_id integer not null,
    asset_id integer not null references assets (id) on delete restrict,
    share ${DECIMAL} not null,
    fractional integer not null default 0 check (fractional in (0, 1)),
    retired integer not null default 0 check (retired in (0, 1)),
    position integer not null,
    foreign key (owner_id, plan_id) references plans (owner_id, id) on delete cascade,
    foreign key (plan_id, class_id) references plan_classes (plan_id, id) on delete cascade,
    unique (plan_id, asset_id),
    unique (owner_id, id),
    check ${percentage("share", "retired")}
  )`,
  "create index plan_securities_class on plan_securities (class_id, position)",
  "create index plan_securities_asset on plan_securities (asset_id)",
  `create table plan_links (
    owner_id integer not null,
    plan_id integer not null,
    portfolio_id integer not null,
    movement_id integer not null,
    primary key (plan_id, movement_id),
    foreign key (owner_id, portfolio_id, plan_id) references plans (owner_id, portfolio_id, id)
      on delete cascade,
    foreign key (portfolio_id, movement_id) references movements (portfolio_id, id)
      on delete cascade
  ) without rowid`,
  "create index plan_links_movement on plan_links (movement_id)",
  // The asked figures of an ended month (domain.md "Month by month"), one row per security of the
  // plan as it was then. class_id goes null when the class is deleted; class_name keeps its name then.
  // price is the unit price in EUR on the month's last day, null when the security had none.
  `create table plan_months (
    owner_id integer not null,
    plan_id integer not null,
    month text not null check ${month("month")},
    asset_id integer not null references assets (id) on delete restrict,
    class_id integer references plan_classes (id) on delete set null,
    class_name text not null,
    asked_units ${DECIMAL} not null check ${nonNegative("asked_units")},
    price ${DECIMAL} check (price is null or ${nonNegative("price")}),
    asked_amount ${DECIMAL} not null check ${nonNegative("asked_amount")},
    primary key (plan_id, month, asset_id),
    foreign key (owner_id, plan_id) references plans (owner_id, id) on delete cascade
  ) without rowid`,
  "create index plan_months_class on plan_months (class_id) where class_id is not null",
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) {
    await sql.raw(statement).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of ["plan_months", "plan_links", "plan_securities", "plan_classes", "plans"]) {
    await db.schema.dropTable(table).execute();
  }
  await sql`drop index movements_portfolio_id`.execute(db);
  await sql`drop index portfolios_owner_id`.execute(db);
}
