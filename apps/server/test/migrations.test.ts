import { type Kysely, sql } from "kysely";
import { Migrator } from "kysely/migration";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest, migrations } from "../src/db/migrate.ts";

/**
 * Guardrail 7: a database created at any earlier migration, with data, upgrades to the latest
 * without loss. Every migration that adds tables registers here a seed (raw SQL valid at that
 * version) and a check (what must still be true at the latest version).
 */
interface Fixture {
  seed: (db: Kysely<unknown>) => Promise<void>;
  check: (db: Kysely<unknown>) => Promise<void>;
}

const run = (db: Kysely<unknown>, statements: string[]) =>
  statements.reduce(
    (p, s) =>
      p.then(() =>
        sql
          .raw(s)
          .execute(db)
          .then(() => {}),
      ),
    Promise.resolve(),
  );

const rows = async (db: Kysely<unknown>, query: string) => (await sql.raw(query).execute(db)).rows;

const fixtures: Record<string, Fixture> = {
  "0001_init": {
    seed: (db) =>
      run(db, ["update meta set value = '2026-01-01T00:00:00.000Z' where key = 'created_at'"]),
    check: async (db) => {
      expect(await rows(db, "select value from meta where key = 'created_at'")).toEqual([
        { value: "2026-01-01T00:00:00.000Z" },
      ]);
    },
  },
  "0002_core": {
    seed: (db) =>
      run(db, [
        "insert into users (id, username, display_name, password_hash, is_admin, created_at) values (1, 'anna', 'Anna', 'x', 1, '2026-01-01T00:00:00.000Z')",
        "insert into portfolios (id, owner_id, name, created_at) values (1, 1, 'Lungo', '2026-01-01T00:00:00.000Z')",
        `insert into assets (id, owner_id, type, name, ticker, exchange, quote_currency, tax_class, maturity_date, coupon_rate, coupon_frequency, price_provider, price_key, created_at)
           values (1, null, 'bond', 'BTP 3% 2030', 'BTP30', 'MOT', 'EUR', 'government', '2030-03-01', '3', 2, 'borsa_italiana', 'IT0000000001.MOT', '2026-01-01T00:00:00.000Z')`,
        "insert into asset_isins (asset_id, isin) values (1, 'IT0000000001')",
        `insert into movements (id, portfolio_id, asset_id, type, date, currency, fx_rate, quantity, price, fees, accrued_interest, created_at, updated_at)
           values (1, 1, 1, 'buy', '2025-11-10', 'EUR', '1', '10000', '98.5', '5', '58.01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        "insert into daily_prices (asset_id, date, close) values (1, '2026-11-27', '99.2')",
        "insert into latest_prices (asset_id, price, as_of, fetched_at) values (1, '99.21', '2026-11-27T16:35:00.000Z', '2026-11-27T16:50:00.000Z')",
        "insert into fx_rates (currency, date, rate) values ('USD', '2026-11-27', '1.0512')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select username from users")).toEqual([{ username: "anna" }]);
      expect(await rows(db, "select name from portfolios")).toEqual([{ name: "Lungo" }]);
      expect(await rows(db, "select isin from asset_isins")).toEqual([{ isin: "IT0000000001" }]);
      expect(
        await rows(db, "select quantity, price, fees, accrued_interest from movements"),
      ).toEqual([{ quantity: "10000", price: "98.5", fees: "5", accrued_interest: "58.01" }]);
      expect(await rows(db, "select close from daily_prices")).toEqual([{ close: "99.2" }]);
      expect(await rows(db, "select price from latest_prices")).toEqual([{ price: "99.21" }]);
      expect(await rows(db, "select rate from fx_rates")).toEqual([{ rate: "1.0512" }]);
    },
  },
  "0003_asset_binding_unique": {
    seed: (db) =>
      run(db, [
        `insert into assets (id, owner_id, type, name, quote_currency, tax_class, price_provider, price_key, created_at)
           values (2, null, 'etf', 'SWDA', 'EUR', 'standard', 'borsa_italiana', 'SWDA.ETF', 'now')`,
      ]),
    check: async (db) => {
      expect(await rows(db, "select name from assets where id = 2")).toEqual([{ name: "SWDA" }]);
      await expect(
        sql
          .raw(`insert into assets (owner_id, type, name, quote_currency, tax_class, price_provider, price_key, created_at)
                 values (null, 'etf', 'dup', 'EUR', 'standard', 'borsa_italiana', 'SWDA.ETF', 'now')`)
          .execute(db),
      ).rejects.toThrow(/UNIQUE/);
    },
  },
  "0004_redemption_dismissals": {
    seed: (db) =>
      run(db, [
        "insert into redemption_dismissals (portfolio_id, asset_id, created_at) values (1, 1, 'now')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select portfolio_id, asset_id from redemption_dismissals")).toEqual([
        { portfolio_id: 1, asset_id: 1 },
      ]);
    },
  },
  "0005_asset_countries": {
    seed: (db) =>
      run(db, [
        "insert into asset_profiles (asset_id, as_of, fetched_at) values (1, '2026-10-31', 'now')",
        "insert into asset_countries (asset_id, country, percent) values (1, 'IT', '99.5')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select country, percent from asset_countries")).toEqual([
        { country: "IT", percent: "99.5" },
      ]);
      expect(await rows(db, "select as_of from asset_profiles")).toEqual([{ as_of: "2026-10-31" }]);
    },
  },
  "0006_benchmark": {
    seed: (db) =>
      run(db, [
        `insert into assets (id, owner_id, type, name, quote_currency, tax_class, price_provider, price_key, compare_only, created_at)
           values (3, null, 'etf', 'MSCI World', 'USD', 'standard', 'onvista', 'INDEX/1@2', 1, 'now')`,
        "update users set benchmark_asset_id = 3 where id = 1",
      ]),
    check: async (db) => {
      expect(await rows(db, "select benchmark_asset_id as b from users")).toEqual([{ b: 3 }]);
      // Before 0007 it was shown on every portfolio, so every portfolio keeps it.
      expect(await rows(db, "select benchmark_asset_id as b from portfolios")).toEqual([{ b: 3 }]);
      expect(await rows(db, "select id from assets where compare_only = 1")).toEqual([{ id: 3 }]);
    },
  },
  "0007_portfolio_benchmark": {
    seed: (db) => run(db, ["update portfolios set benchmark_asset_id = 3 where id = 1"]),
    check: async (db) => {
      expect(await rows(db, "select benchmark_asset_id as b from portfolios")).toEqual([{ b: 3 }]);
    },
  },
  "0008_import": {
    seed: (db) =>
      run(db, [
        "update movements set import_key = 'order|A' where id = 1",
        "insert into import_aliases (owner_id, security_key, asset_id) values (1, 'IT0000000009', 1)",
        "insert into import_presets (owner_id, name, mapping, updated_at) values (1, 'Banca', '{}', 'now')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select import_key from movements where id = 1")).toEqual([
        { import_key: "order|A" },
      ]);
      expect(await rows(db, "select asset_id from import_aliases")).toEqual([{ asset_id: 1 }]);
      expect(await rows(db, "select name from import_presets")).toEqual([{ name: "Banca" }]);
    },
  },
};

const names = Object.keys(migrations);

describe("migrations", () => {
  it("every migration has an upgrade fixture", () => {
    expect(Object.keys(fixtures)).toEqual(names);
  });

  for (const [index, name] of names.entries()) {
    it(`a database at ${name} with data upgrades to the latest without loss`, async () => {
      const db = openDatabase(":memory:") as unknown as Kysely<unknown>;
      const migrator = new Migrator({
        db,
        provider: { getMigrations: async () => migrations },
      });
      const result = await migrator.migrateTo(name);
      expect(result.error).toBeUndefined();
      const applied = names.slice(0, index + 1);
      for (const n of applied) await fixtures[n]?.seed(db);
      await migrateToLatest(db as unknown as Db);
      for (const n of applied) await fixtures[n]?.check(db);
      await db.destroy();
    });
  }
});

describe("schema constraints", () => {
  let db: Db;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await migrateToLatest(db);
    await run(db as unknown as Kysely<unknown>, [
      "insert into users (id, username, display_name, password_hash, created_at) values (1, 'anna', 'Anna', 'x', 'now')",
      "insert into portfolios (id, owner_id, name, created_at) values (1, 1, 'P', 'now')",
      "insert into assets (id, type, name, quote_currency, tax_class, price_provider, price_key, created_at) values (1, 'etf', 'ETF', 'EUR', 'standard', 'borsa_italiana', 'X.ETF', 'now')",
    ]);
  });

  afterEach(async () => {
    await db.destroy();
  });

  const insertBuy = (quantity: unknown, price: unknown = "100") =>
    sql`insert into movements (portfolio_id, asset_id, type, date, currency, fx_rate, quantity, price, fees, created_at, updated_at)
        values (1, 1, 'buy', '2025-01-10', 'EUR', '1', ${quantity}, ${price}, '0', 'now', 'now')`.execute(
      db,
    );

  it("accepts decimal strings", async () => {
    for (const q of ["1", "10.5", "0.00000001", "123456789012345678901234567890.123"]) {
      await insertBuy(q);
    }
  });

  it("rejects anything that is not a positive decimal string", async () => {
    for (const q of ["0", "-1", "1e5", "1.", ".5", "1,5", "1.2.3", "", "abc", 1.5, 2]) {
      await expect(insertBuy(q), String(q)).rejects.toThrow(/CHECK/);
    }
    await expect(insertBuy("1", "-1")).rejects.toThrow(/CHECK/);
  });

  it("requires bond fields on bonds", async () => {
    await expect(
      sql`insert into assets (type, name, quote_currency, tax_class, price_provider, price_key, created_at)
          values ('bond', 'B', 'EUR', 'government', 'borsa_italiana', 'k', 'now')`.execute(db),
    ).rejects.toThrow(/CHECK/);
  });

  it("refuses to delete a portfolio that has movements", async () => {
    await insertBuy("1");
    await expect(sql`delete from portfolios where id = 1`.execute(db)).rejects.toThrow(
      /FOREIGN KEY/,
    );
  });
});
