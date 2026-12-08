import { type Kysely, sql } from "kysely";

// Migrations are never edited once merged: add a new one instead.
// What an ETF holds by asset class and by sector (D18, M19-T2), next to its countries and with the
// same checks. Every asset is asked again at the next start: the refresh also rewrites the
// countries, and a failure of the source leaves the old ones.

/** Same check as asset_countries.percent (0005): a non-negative decimal string. */
const PERCENT = `/* decimal */ not null check (typeof(percent) = 'text'
      and percent glob '[0-9]*' and percent not glob '*[^0-9.]*'
      and percent not glob '*.*.*' and percent not glob '*.')`;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `create table asset_mix (
        asset_id integer not null references assets (id) on delete cascade,
        class text not null check (class in ('equity', 'bond', 'cash', 'commodity', 'other')),
        percent ${PERCENT},
        primary key (asset_id, class)
      ) without rowid`,
    )
    .execute(db);
  await sql
    .raw(
      `create table asset_sectors (
        asset_id integer not null references assets (id) on delete cascade,
        sector text not null check (sector in ('technology', 'financials', 'consumer',
          'industrials', 'health_care', 'energy', 'materials', 'utilities', 'real_estate', 'cash',
          'other')),
        percent ${PERCENT},
        primary key (asset_id, sector)
      ) without rowid`,
    )
    .execute(db);
  await sql`delete from asset_profiles`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table asset_sectors`.execute(db);
  await sql`drop table asset_mix`.execute(db);
}
