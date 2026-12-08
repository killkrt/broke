import { type Kysely, sql } from "kysely";
import { Migrator } from "kysely/migration";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { LoginLimiter } from "../src/auth/rate-limit.ts";
import { createUser } from "../src/auth/users.ts";
import { allowSchemaEdits, type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest, migrations } from "../src/db/migrate.ts";
import { fixtureHttp } from "../src/prices/http.ts";
import { createPrices } from "../src/prices/index.ts";
import { FIXTURES, PASSWORD } from "./helpers.ts";
import { RECORDED_AT } from "./price-scenarios.ts";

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
      // Emptied by 0015 when the database was older (tested below).
      expect(await rows(db, "select as_of from asset_profiles")).toEqual(
        expect.arrayContaining([]),
      );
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
  "0013_plans": {
    seed: (db) =>
      run(db, [
        `insert into plans (id, owner_id, portfolio_id, state, target, target_date, budget, created_on, recorded_through, created_at, updated_at)
           values (1, 1, 1, 'active', '40000', '2027-12-31', '1400', '2026-12-03', '2026-11', 'now', 'now')`,
        "insert into plan_classes (id, owner_id, plan_id, name, weight, retired, position) values (1, 1, 1, 'Azioni', '65', 0, 0), (2, 1, 1, 'Bond', '35', 0, 1)",
        `insert into plan_securities (id, owner_id, plan_id, class_id, asset_id, share, fractional, retired, position)
           values (1, 1, 1, 1, 2, '100', 0, 0, 0), (2, 1, 1, 2, 3, '100', 1, 0, 0)`,
        "insert into plan_links (owner_id, plan_id, portfolio_id, movement_id) values (1, 1, 1, 1)",
        `insert into plan_months (owner_id, plan_id, month, asset_id, class_id, class_name, asked_units, price, asked_amount)
           values (1, 1, '2026-11', 2, 1, 'Azioni', '77', '11.76', '905.52')`,
      ]),
    check: async (db) => {
      expect(await rows(db, "select state, target, budget, recorded_through from plans")).toEqual([
        { state: "active", target: "40000", budget: "1400", recorded_through: "2026-11" },
      ]);
      expect(await rows(db, "select name, weight from plan_classes order by position")).toEqual([
        { name: "Azioni", weight: "65" },
        { name: "Bond", weight: "35" },
      ]);
      expect(
        await rows(db, "select asset_id, share, fractional from plan_securities order by id"),
      ).toEqual([
        { asset_id: 2, share: "100", fractional: 0 },
        { asset_id: 3, share: "100", fractional: 1 },
      ]);
      expect(await rows(db, "select movement_id from plan_links")).toEqual([{ movement_id: 1 }]);
      expect(await rows(db, "select asked_units, price, asked_amount from plan_months")).toEqual([
        { asked_units: "77", price: "11.76", asked_amount: "905.52" },
      ]);
    },
  },
  "0014_risk_free": {
    seed: (db) =>
      run(db, [
        "insert into risk_free_rates (date, rate) values ('2021-06-01', '-0.565'), ('2026-11-27', '2.443')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select date, rate from risk_free_rates order by date")).toEqual([
        { date: "2021-06-01", rate: "-0.565" },
        { date: "2026-11-27", rate: "2.443" },
      ]);
      await expect(
        run(db, ["insert into risk_free_rates (date, rate) values ('2026-11-28', 2.4)"]),
      ).rejects.toThrow(/CHECK/);
    },
  },
  "0015_composition": {
    seed: (db) =>
      run(db, [
        "insert into asset_mix (asset_id, class, percent) values (1, 'equity', '99.53'), (1, 'cash', '0.35')",
        "insert into asset_sectors (asset_id, sector, percent) values (1, 'technology', '36.95')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select class, percent from asset_mix order by class")).toEqual([
        { class: "cash", percent: "0.35" },
        { class: "equity", percent: "99.53" },
      ]);
      expect(await rows(db, "select sector, percent from asset_sectors")).toEqual([
        { sector: "technology", percent: "36.95" },
      ]);
      await expect(
        run(db, ["insert into asset_mix (asset_id, class, percent) values (1, 'crypto', '1')"]),
      ).rejects.toThrow(/CHECK/);
      await expect(
        run(db, ["insert into asset_sectors (asset_id, sector, percent) values (1, 'other', 1)"]),
      ).rejects.toThrow(/CHECK/);
    },
  },
  "0016_class_choices": {
    seed: (db) =>
      run(db, [
        "insert into asset_class_choices (owner_id, asset_id, class) values (1, 1, 'bond')",
      ]),
    check: async (db) => {
      expect(await rows(db, "select owner_id, asset_id, class from asset_class_choices")).toEqual([
        { owner_id: 1, asset_id: 1, class: "bond" },
      ]);
      await expect(
        run(db, [
          "insert into asset_class_choices (owner_id, asset_id, class) values (1, 1, 'gold')",
        ]),
      ).rejects.toThrow(/CHECK|UNIQUE|PRIMARY/);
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

describe("plans (0013)", () => {
  let db: Db;
  const k = () => db as unknown as Kysely<unknown>;
  const fails = (statement: string, error: RegExp) =>
    expect(run(k(), [statement]), statement).rejects.toThrow(error);

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await migrateToLatest(db);
    await run(k(), [
      "insert into users (id, username, display_name, password_hash, created_at) values (1, 'anna', 'Anna', 'x', 'now'), (2, 'bruno', 'Bruno', 'x', 'now')",
      "insert into portfolios (id, owner_id, name, created_at) values (1, 1, 'P', 'now'), (2, 1, 'Q', 'now'), (3, 2, 'B', 'now')",
      "insert into assets (id, type, name, quote_currency, tax_class, price_provider, price_key, created_at) values (1, 'etf', 'A', 'EUR', 'standard', 'borsa_italiana', 'A.ETF', 'now'), (2, 'etf', 'B', 'EUR', 'standard', 'borsa_italiana', 'B.ETF', 'now')",
      `insert into movements (id, portfolio_id, asset_id, type, date, currency, fx_rate, quantity, price, fees, created_at, updated_at)
         values (1, 1, 1, 'buy', '2026-10-01', 'EUR', '1', '10', '100', '0', 'now', 'now'),
                (2, 2, 1, 'buy', '2026-10-01', 'EUR', '1', '10', '100', '0', 'now', 'now')`,
      `insert into plans (id, owner_id, portfolio_id, state, target, target_date, created_on, created_at, updated_at)
         values (1, 1, 1, 'active', '1000', '2027-12-31', '2026-10-01', 'now', 'now')`,
      "insert into plan_classes (id, owner_id, plan_id, name, weight, position) values (1, 1, 1, 'Azioni', '100', 0)",
      "insert into plan_securities (id, owner_id, plan_id, class_id, asset_id, share, position) values (1, 1, 1, 1, 1, '100', 0)",
    ]);
  });

  afterEach(async () => {
    await db.destroy();
  });

  const plan = (id: number, portfolio: number, state: string, owner = 1) =>
    `insert into plans (id, owner_id, portfolio_id, state, target, target_date, created_on, closed_on, created_at, updated_at)
       values (${id}, ${owner}, ${portfolio}, '${state}', '1000', '2027-12-31', '2026-10-01', ${state === "closed" ? "'2026-11-01'" : "null"}, 'now', 'now')`;
  const count = async (table: string) =>
    (await rows(k(), `select count(*) as n from ${table}`))[0] as { n: number };

  it("allows one active plan per portfolio, and closed ones beside it", async () => {
    await fails(plan(2, 1, "active"), /UNIQUE/);
    await run(k(), [plan(2, 1, "closed"), plan(3, 2, "active")]);
    await fails(
      "insert into plans (owner_id, portfolio_id, state, target, target_date, created_on, created_at, updated_at) values (1, 1, 'closed', '1', '2027-01-01', '2026-01-01', 'now', 'now')",
      /CHECK/,
    );
  });

  it("never puts a plan on another owner's portfolio", async () => {
    await fails(plan(2, 3, "active"), /FOREIGN KEY/);
  });

  it("checks amounts, weights and shares", async () => {
    for (const t of ["0", "-1", "1e3", 5]) {
      await expect(
        sql`update plans set target = ${t} where id = 1`.execute(db),
        String(t),
      ).rejects.toThrow(/CHECK/);
    }
    for (const w of ["0", "100.01", "101", "33.333", "-5", 50]) {
      await expect(
        sql`update plan_classes set weight = ${w} where id = 1`.execute(db),
        String(w),
      ).rejects.toThrow(/CHECK/);
    }
    for (const w of ["0.01", "33.33", "100"])
      await sql`update plan_classes set weight = ${w}`.execute(db);
    // 0 exactly when retired.
    await expect(sql`update plan_securities set retired = 1`.execute(db)).rejects.toThrow(/CHECK/);
    await sql`update plan_securities set retired = 1, share = '0'`.execute(db);
    await expect(sql`update plan_securities set retired = 0`.execute(db)).rejects.toThrow(/CHECK/);
  });

  it("lists an asset once per plan, in a class of the same plan", async () => {
    await fails(
      "insert into plan_securities (owner_id, plan_id, class_id, asset_id, share, position) values (1, 1, 1, 1, '50', 1)",
      /UNIQUE/,
    );
    await run(k(), [plan(2, 2, "active")]);
    await fails(
      "insert into plan_securities (owner_id, plan_id, class_id, asset_id, share, position) values (1, 2, 1, 2, '100', 0)",
      /FOREIGN KEY/,
    );
    await fails(
      "insert into plan_classes (owner_id, plan_id, name, weight, position) values (2, 1, 'X', '10', 1)",
      /FOREIGN KEY/,
    );
  });

  it("links only movements of the plan's portfolio", async () => {
    await run(k(), [
      "insert into plan_links (owner_id, plan_id, portfolio_id, movement_id) values (1, 1, 1, 1)",
    ]);
    await fails(
      "insert into plan_links (owner_id, plan_id, portfolio_id, movement_id) values (1, 1, 1, 2)",
      /FOREIGN KEY/,
    );
    await fails(
      "insert into plan_links (owner_id, plan_id, portfolio_id, movement_id) values (1, 1, 2, 2)",
      /FOREIGN KEY/,
    );
    // A linked movement cannot change portfolio while linked: the API drops the link first.
    await fails("update movements set portfolio_id = 2 where id = 1", /FOREIGN KEY/);
    await run(k(), ["delete from movements where id = 1"]);
    expect(await count("plan_links")).toEqual({ n: 0 });
  });

  it("deletes everything of a plan with it, and plans with their portfolio", async () => {
    await run(k(), [
      "insert into plan_links (owner_id, plan_id, portfolio_id, movement_id) values (1, 1, 1, 1)",
      `insert into plan_months (owner_id, plan_id, month, asset_id, class_id, class_name, asked_units, price, asked_amount)
         values (1, 1, '2026-10', 1, 1, 'Azioni', '3', null, '0')`,
    ]);
    // The month keeps the class's name when the class goes.
    await run(k(), ["delete from plan_classes where id = 1"]);
    expect(await count("plan_securities")).toEqual({ n: 0 });
    expect(await rows(k(), "select class_id, class_name from plan_months")).toEqual([
      { class_id: null, class_name: "Azioni" },
    ]);
    await run(k(), ["delete from plans where id = 1"]);
    for (const t of ["plan_classes", "plan_securities", "plan_links", "plan_months"]) {
      expect(await count(t), t).toEqual({ n: 0 });
    }
    expect(await count("movements")).toEqual({ n: 2 });
    await run(k(), [plan(4, 3, "active", 2), "delete from portfolios where id = 3"]);
    expect(await count("plans")).toEqual({ n: 0 });
  });
});

describe("0015_composition", () => {
  it("asks every asset again for its composition, keeping the countries meanwhile", async () => {
    const raw = openDatabase(":memory:");
    allowSchemaEdits(raw, true);
    const db = raw as unknown as Kysely<unknown>;
    const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
    expect((await migrator.migrateTo("0014_risk_free")).error).toBeUndefined();
    await run(db, [
      "insert into assets (id, type, name, quote_currency, tax_class, price_provider, price_key, created_at) values (1, 'etf', 'ETF', 'EUR', 'standard', 'borsa_italiana', 'X.ETF', 'now')",
      "insert into asset_profiles (asset_id, as_of, fetched_at) values (1, '2026-10-31', 'now')",
      "insert into asset_countries (asset_id, country, percent) values (1, 'US', '70')",
    ]);
    await migrateToLatest(db as unknown as Db);
    expect(await rows(db, "select * from asset_profiles")).toEqual([]);
    expect(await rows(db, "select country from asset_countries")).toEqual([{ country: "US" }]);
    await db.destroy();
  });
});

describe("0013_plans on the M14 schema", () => {
  /** Every table there was before 0013, row by row. */
  const dump = async (db: Kysely<unknown>) => {
    const tables = (await rows(
      db,
      "select name from sqlite_schema where type = 'table' and name not like 'plan%' and name not in ('risk_free_rates', 'asset_mix', 'asset_sectors', 'asset_class_choices') and name not like 'kysely%' and name not like 'sqlite%' order by name",
    )) as { name: string }[];
    const out: Record<string, unknown[]> = {};
    for (const { name } of tables)
      out[name] = await rows(db, `select * from "${name}" order by 1, 2`);
    return out;
  };

  /** What the API answers about the portfolio: headline, positions, series, statistics. */
  const numbers = async (db: Db) => {
    const prices = createPrices(db, fixtureHttp(FIXTURES), { now: () => RECORDED_AT });
    const app = await buildApp({
      db,
      version: "test",
      limiter: new LoginLimiter(),
      prices,
      now: () => RECORDED_AT,
    });
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "anna", password: PASSWORD, client: "ios" },
    });
    const authorization = `Bearer ${login.json().token as string}`;
    const get = async (url: string) => {
      const res = await app.inject({
        method: "GET",
        url: `/api${url}`,
        headers: { authorization },
      });
      expect(res.statusCode, `${url} ${res.body}`).toBe(200);
      return res.json();
    };
    const out = {
      portfolios: await get("/portfolios"),
      overview: await get("/overview?portfolioId=1"),
      total: await get("/overview"),
      performance: await get("/performance?portfolioId=1&horizon=max"),
      statistics: await get("/statistics?portfolioId=1&horizon=max"),
    };
    await prices.service.stop();
    await app.close();
    return out;
  };

  it("leaves every row and every portfolio number unchanged", async () => {
    const db = openDatabase(":memory:");
    const k = db as unknown as Kysely<unknown>;
    const migrator = new Migrator({ db: k, provider: { getMigrations: async () => migrations } });
    allowSchemaEdits(db, true);
    expect((await migrator.migrateTo("0012_user_language")).error).toBeUndefined();
    allowSchemaEdits(db, false);
    await createUser(db, {
      username: "anna",
      displayName: "Anna",
      password: PASSWORD,
      isAdmin: true,
    });
    await run(k, [
      "insert into portfolios (id, owner_id, name, created_at, position) values (1, 1, 'Lungo', '2026-01-01T00:00:00.000Z', 0)",
      `insert into assets (id, type, name, quote_currency, tax_class, price_provider, price_key, created_at)
         values (1, 'etf', 'ETF', 'EUR', 'standard', 'manual', null, '2026-01-01T00:00:00.000Z'),
                (2, 'stock', 'USD stock', 'USD', 'standard', 'manual', null, '2026-01-01T00:00:00.000Z')`,
      `insert into movements (portfolio_id, asset_id, type, date, currency, fx_rate, quantity, price, fees, split_new, split_old, gross_amount, tax_withheld, created_at, updated_at)
         values (1, 1, 'buy', '2025-01-10', 'EUR', '1', '10', '100', '5', null, null, null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                (1, 1, 'buy', '2025-03-05', 'EUR', '1', '5', '110', '5', null, null, null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                (1, 1, 'sell', '2025-06-02', 'EUR', '1', '6', '120', '5', null, null, null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                (1, 1, 'split', '2025-09-01', 'EUR', '1', null, null, null, '3', '1', null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                (1, 2, 'buy', '2025-02-03', 'USD', '1.04', '20', '50', '2', null, null, null, null, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
                (1, 2, 'dividend', '2025-05-15', 'USD', '1.12', null, null, null, null, null, '10', '2.6', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      `insert into daily_prices (asset_id, date, close)
         values (1, '2025-06-30', '121'), (1, '2025-10-01', '41.5'), (1, '2026-11-27', '42'),
                (2, '2025-06-30', '31'), (2, '2026-11-27', '32')`,
      "insert into fx_rates (currency, date, rate) values ('USD', '2025-01-02', '1.03'), ('USD', '2026-11-27', '1.16')",
    ]);
    // The statistics read the rates of 0014: an empty table stands in for it while the numbers
    // of the old schema are taken.
    await run(k, ["create table risk_free_rates (date text primary key, rate) without rowid"]);
    const before = await numbers(db);
    await run(k, ["drop table risk_free_rates"]);
    const rowsBefore = await dump(k);
    await migrateToLatest(db);
    expect(await dump(k)).toEqual(rowsBefore);
    expect(await numbers(db)).toEqual(before);
    // The movement list reads the links, so it is read only after the migration: no movement is
    // linked to a plan (its rows are compared above).
    const service = createPrices(db, fixtureHttp(FIXTURES), { now: () => RECORDED_AT });
    const login = await buildApp({
      db,
      version: "test",
      limiter: new LoginLimiter(),
      prices: service,
    });
    const token = (
      await login.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: "anna", password: PASSWORD, client: "ios" },
      })
    ).json().token as string;
    const list = (
      await login.inject({
        method: "GET",
        url: "/api/movements",
        headers: { authorization: `Bearer ${token}` },
      })
    ).json() as { planIds: number[] }[];
    expect(list).toHaveLength(6);
    expect(list.every((m) => m.planIds.length === 0)).toBe(true);
    await service.service.stop();
    await login.close();
    // Something to compare: a series and statistics, not just empty answers.
    expect(before.performance.performance).not.toBeNull();
    expect(before.statistics.statistics).not.toBeNull();
    await db.destroy();
  });
});
