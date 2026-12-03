import { type Kysely, sql } from "kysely";
import { Migrator } from "kysely/migration";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { allowSchemaEdits, type Db, openDatabase } from "../src/db/database.ts";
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
      expect(await rows(db, "select isin from asset_isins where asset_id = 1")).toEqual([
        { isin: "IT0000000001" },
      ]);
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
  "0009_portfolio_position": {
    seed: (db) => run(db, ["update portfolios set position = 4 where id = 1"]),
    check: async (db) => {
      expect(await rows(db, "select position from portfolios where id = 1")).toEqual([
        { position: 4 },
      ]);
    },
  },
  "0010_cash": {
    seed: (db) =>
      run(db, [
        "insert into cash_accounts (id, owner_id, name, created_at) values (1, 1, 'Conto', 'now'), (2, 1, 'Deposito', 'now')",
        `insert into cash_movements (owner_id, type, date, amount, account_id, to_account_id, note, created_at, updated_at)
           values (1, 'correction', '2026-01-05', '5000', 1, null, null, 'now', 'now'),
                  (1, 'transfer', '2026-01-20', '1500', 1, 2, 'giro', 'now', 'now')`,
        "insert into goals (id, owner_id, name, target, created_at) values (1, 1, 'Auto', '15000', 'now')",
        "insert into cash_locks (owner_id, goal_id, account_id, amount) values (1, 1, 2, '1000')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select name from cash_accounts order by id")).toEqual([
        { name: "Conto" },
        { name: "Deposito" },
      ]);
      expect(await rows(db, "select type, amount from cash_movements order by id")).toEqual([
        { type: "correction", amount: "5000" },
        { type: "transfer", amount: "1500" },
      ]);
      expect(await rows(db, "select target from goals")).toEqual([{ target: "15000" }]);
      expect(await rows(db, "select amount from cash_locks")).toEqual([{ amount: "1000" }]);
    },
  },
  "0011_crypto": {
    seed: (db) =>
      run(db, [
        `insert into assets (id, owner_id, type, name, quote_currency, tax_class, price_provider, price_key, created_at)
           values (90, null, 'crypto', 'Bitcoin', 'EUR', 'standard', 'onvista', 'CRYPTO/BTCEUR@1', 'now')`,
        "insert into asset_isins (asset_id, isin) values (90, 'EU000A2YZK67')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select type from assets where id = 90")).toEqual([{ type: "crypto" }]);
      expect(await rows(db, "select isin from asset_isins where asset_id = 90")).toEqual([
        { isin: "EU000A2YZK67" },
      ]);
      // The CHECK is still there, only wider.
      await expect(
        run(db, [
          "insert into assets (owner_id, type, name, quote_currency, tax_class, price_provider, created_at) values (null, 'gold', 'x', 'EUR', 'standard', 'manual', 'now')",
        ]),
      ).rejects.toThrow(/CHECK/);
    },
  },
  "0012_user_language": {
    seed: (db) => run(db, ["update users set language = 'en' where id = 1"]),
    check: async (db) => {
      expect(await rows(db, "select language from users where id = 1")).toEqual([
        { language: "en" },
      ]);
      await expect(run(db, ["update users set language = 'de'"])).rejects.toThrow(/CHECK/);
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
      const raw = openDatabase(":memory:");
      allowSchemaEdits(raw, true);
      const db = raw as unknown as Kysely<unknown>;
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

describe("0009_portfolio_position", () => {
  it("numbers existing portfolios per owner in the order they were created", async () => {
    const db = openDatabase(":memory:") as unknown as Kysely<unknown>;
    const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
    expect((await migrator.migrateTo("0008_import")).error).toBeUndefined();
    await run(db, [
      "insert into users (id, username, display_name, password_hash, created_at) values (1, 'anna', 'Anna', 'x', 'now'), (2, 'bruno', 'Bruno', 'x', 'now')",
      "insert into portfolios (id, owner_id, name, created_at) values (1, 1, 'C', '2026-03-01'), (2, 1, 'A', '2026-01-01'), (3, 2, 'X', '2026-02-01'), (4, 1, 'B', '2026-01-01')",
    ]);
    await migrateToLatest(db as unknown as Db);
    expect(await rows(db, "select id, position from portfolios order by id")).toEqual([
      { id: 1, position: 2 },
      { id: 2, position: 0 },
      { id: 3, position: 0 },
      { id: 4, position: 1 },
    ]);
    await db.destroy();
  });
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

  describe("cash", () => {
    beforeEach(async () => {
      await run(db as unknown as Kysely<unknown>, [
        "insert into users (id, username, display_name, password_hash, created_at) values (2, 'bruno', 'Bruno', 'x', 'now')",
        "insert into cash_accounts (id, owner_id, name, created_at) values (1, 1, 'A', 'now'), (2, 1, 'B', 'now'), (3, 2, 'C', 'now')",
        "insert into goals (id, owner_id, name, created_at) values (1, 1, 'G', 'now'), (2, 2, 'H', 'now')",
      ]);
    });

    const move = (type: string, amount: unknown, from: number, to: number | null, owner = 1) =>
      sql`insert into cash_movements (owner_id, type, date, amount, account_id, to_account_id, created_at, updated_at)
          values (${owner}, ${type}, '2026-01-10', ${amount}, ${from}, ${to}, 'now', 'now')`.execute(
        db,
      );

    it("accepts corrections of either sign and positive transfers", async () => {
      await move("correction", "-12.5", 1, null);
      await move("correction", "300", 1, null);
      await move("transfer", "10", 1, 2);
    });

    it("rejects a zero or non-decimal correction and a non-positive transfer", async () => {
      for (const a of ["0", "0.00", "-0", "1e3", 5]) {
        await expect(move("correction", a, 1, null), String(a)).rejects.toThrow(/CHECK/);
      }
      await expect(move("transfer", "-10", 1, 2)).rejects.toThrow(/CHECK/);
      await expect(move("transfer", "10", 1, 1)).rejects.toThrow(/CHECK/);
      await expect(move("transfer", "10", 1, null)).rejects.toThrow(/CHECK/);
      await expect(move("correction", "10", 1, 2)).rejects.toThrow(/CHECK/);
    });

    it("never joins two owners' rows", async () => {
      await expect(move("transfer", "10", 1, 3)).rejects.toThrow(/FOREIGN KEY/);
      await expect(move("correction", "10", 3, null)).rejects.toThrow(/FOREIGN KEY/);
      await expect(
        sql`insert into cash_locks (owner_id, goal_id, account_id, amount) values (1, 2, 1, '5')`.execute(
          db,
        ),
      ).rejects.toThrow(/FOREIGN KEY/);
      await expect(
        sql`insert into cash_locks (owner_id, goal_id, account_id, amount) values (1, 1, 3, '5')`.execute(
          db,
        ),
      ).rejects.toThrow(/FOREIGN KEY/);
    });

    it("keeps an account with movements; its locks go with it", async () => {
      await sql`insert into cash_locks (owner_id, goal_id, account_id, amount) values (1, 1, 2, '5')`.execute(
        db,
      );
      await move("correction", "10", 1, null);
      await expect(sql`delete from cash_accounts where id = 1`.execute(db)).rejects.toThrow(
        /FOREIGN KEY/,
      );
      await sql`delete from cash_accounts where id = 2`.execute(db);
      expect((await sql`select count(*) as n from cash_locks`.execute(db)).rows).toEqual([
        { n: 0 },
      ]);
    });

    it("a lock is positive", async () => {
      for (const a of ["0", "-1"]) {
        await expect(
          sql`insert into cash_locks (owner_id, goal_id, account_id, amount) values (1, 1, 1, ${a})`.execute(
            db,
          ),
        ).rejects.toThrow(/CHECK/);
      }
    });
  });

  it("refuses to delete a portfolio that has movements", async () => {
    await insertBuy("1");
    await expect(sql`delete from portfolios where id = 1`.execute(db)).rejects.toThrow(
      /FOREIGN KEY/,
    );
  });
});
