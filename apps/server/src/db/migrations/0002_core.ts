import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.

/**
 * Decimal columns are declared without a type, so they have no affinity: a number bound by mistake is
 * stored as a number and rejected by the typeof check, instead of being silently turned into text.
 */
const DECIMAL = "/* decimal */";

/** SQL condition: `column` holds a decimal string (`-?\d+(\.\d+)?`). Guardrail 1: amounts are TEXT, never REAL. */
function decimal(column: string): string {
  return `(typeof(${column}) = 'text'
    and (${column} glob '[0-9]*' or ${column} glob '-[0-9]*')
    and substr(${column}, case when ${column} glob '-*' then 2 else 1 end) not glob '*[^0-9.]*'
    and ${column} not glob '*.*.*'
    and ${column} not glob '*.')`;
}

function decimalOrNull(column: string): string {
  return `(${column} is null or ${decimal(column)})`;
}

/** Strictly positive decimal string. */
function positive(column: string): string {
  return `(${decimal(column)} and ${column} not glob '-*' and ${column} glob '*[1-9]*')`;
}

function nonNegative(column: string): string {
  return `(${decimal(column)} and ${column} not glob '-*')`;
}

function calendarDate(column: string): string {
  return `(${column} glob '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]')`;
}

function currency(column: string): string {
  return `(${column} glob '[A-Z][A-Z][A-Z]')`;
}

const statements = [
  `create table users (
    id integer primary key,
    username text not null unique collate nocase check (length(username) between 1 and 64),
    display_name text not null,
    password_hash text not null,
    is_admin integer not null default 0 check (is_admin in (0, 1)),
    created_at text not null
  )`,
  `create table sessions (
    id integer primary key,
    user_id integer not null references users (id) on delete cascade,
    token_hash text not null unique,
    client text not null check (client in ('web', 'ios')),
    created_at text not null,
    last_seen_at text not null,
    expires_at text not null
  )`,
  "create index sessions_user on sessions (user_id)",
  `create table portfolios (
    id integer primary key,
    owner_id integer not null references users (id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 80),
    created_at text not null,
    unique (owner_id, name)
  )`,
  // owner_id null: reference data found through a provider, shared by everyone.
  // owner_id set: created by hand, visible only to its creator.
  `create table assets (
    id integer primary key,
    owner_id integer references users (id) on delete cascade,
    type text not null check (type in ('stock', 'etf', 'etc_etn', 'bond')),
    name text not null check (length(trim(name)) > 0),
    ticker text,
    exchange text,
    quote_currency text not null check ${currency("quote_currency")},
    tax_class text not null check (tax_class in ('standard', 'government')),
    maturity_date text check (maturity_date is null or ${calendarDate("maturity_date")}),
    coupon_rate ${DECIMAL} check (coupon_rate is null or ${nonNegative("coupon_rate")}),
    coupon_frequency integer check (coupon_frequency is null or coupon_frequency in (1, 2, 4, 12)),
    price_provider text not null check (price_provider in ('borsa_italiana', 'onvista', 'manual')),
    price_key text,
    created_at text not null,
    check (type <> 'bond' or (maturity_date is not null and coupon_rate is not null and coupon_frequency is not null)),
    check (price_provider = 'manual' or price_key is not null)
  )`,
  "create index assets_owner on assets (owner_id)",
  `create table asset_isins (
    asset_id integer not null references assets (id) on delete cascade,
    isin text not null check (isin glob '[A-Z][A-Z][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][0-9]'),
    primary key (asset_id, isin)
  )`,
  "create index asset_isins_isin on asset_isins (isin)",
  // One table for every movement type; type-specific columns are null when they do not apply.
  `create table movements (
    id integer primary key,
    portfolio_id integer not null references portfolios (id) on delete restrict,
    asset_id integer references assets (id) on delete restrict,
    type text not null check (type in ('buy', 'sell', 'redemption', 'dividend', 'coupon', 'split', 'tax')),
    date text not null check ${calendarDate("date")},
    currency text not null check ${currency("currency")},
    fx_rate ${DECIMAL} not null check ${positive("fx_rate")},
    quantity ${DECIMAL} check (quantity is null or ${positive("quantity")}),
    price ${DECIMAL} check (price is null or ${nonNegative("price")}),
    fees ${DECIMAL} check (fees is null or ${nonNegative("fees")}),
    accrued_interest ${DECIMAL} check (accrued_interest is null or ${nonNegative("accrued_interest")}),
    gross_amount ${DECIMAL} check ${decimalOrNull("gross_amount")},
    tax_withheld ${DECIMAL} check ${decimalOrNull("tax_withheld")},
    split_new ${DECIMAL} check (split_new is null or ${positive("split_new")}),
    split_old ${DECIMAL} check (split_old is null or ${positive("split_old")}),
    tax_kind text check (tax_kind is null or tax_kind in ('capital_gain', 'withholding', 'stamp_duty', 'other')),
    amount ${DECIMAL} check ${decimalOrNull("amount")},
    broker text,
    note text,
    generated integer not null default 0 check (generated in (0, 1)),
    created_at text not null,
    updated_at text not null,
    check (type = 'tax' or asset_id is not null),
    check (type not in ('buy', 'sell', 'redemption') or (quantity is not null and price is not null and fees is not null)),
    check (type not in ('dividend', 'coupon') or (gross_amount is not null and tax_withheld is not null)),
    check (type <> 'split' or (split_new is not null and split_old is not null)),
    check (type <> 'tax' or (tax_kind is not null and amount is not null))
  )`,
  "create index movements_portfolio_asset on movements (portfolio_id, asset_id, date)",
  "create index movements_asset on movements (asset_id)",
  `create table daily_prices (
    asset_id integer not null references assets (id) on delete cascade,
    date text not null check ${calendarDate("date")},
    close ${DECIMAL} not null check ${nonNegative("close")},
    primary key (asset_id, date)
  ) without rowid`,
  `create table latest_prices (
    asset_id integer primary key references assets (id) on delete cascade,
    price ${DECIMAL} not null check ${nonNegative("price")},
    as_of text not null,
    fetched_at text not null
  )`,
  `create table fx_rates (
    currency text not null check ${currency("currency")},
    date text not null check ${calendarDate("date")},
    rate ${DECIMAL} not null check ${positive("rate")},
    primary key (currency, date)
  ) without rowid`,
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) {
    await sql.raw(statement).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [
    "fx_rates",
    "latest_prices",
    "daily_prices",
    "movements",
    "asset_isins",
    "assets",
    "portfolios",
    "sessions",
    "users",
  ]) {
    await db.schema.dropTable(table).execute();
  }
}
