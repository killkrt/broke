import path from "node:path";
import { isCanonicalDecimal } from "@broke/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest } from "../src/db/migrate.ts";
import { fixtureHttp, parseJsonExact } from "../src/prices/http.ts";
import { proposedTaxClass } from "../src/prices/search.ts";
import { priceService } from "../src/prices/service.ts";
import { isMarketOpen, romeWallClockToUtc } from "../src/prices/time.ts";
import { clients, RECORDED_AT, scenarios } from "./price-scenarios.ts";

const FIXTURES = path.resolve(import.meta.dirname, "fixtures", "prices");

describe("price providers (recorded fixtures, no network)", () => {
  const c = clients(fixtureHttp(FIXTURES));

  it("resolves an ETF listed in Milan to Borsa Italiana", async () => {
    expect(await scenarios.searchSwdaByIsin(c)).toEqual([
      expect.objectContaining({
        type: "etf",
        isins: ["IE00B4L5Y983"],
        ticker: "SWDA",
        currency: "EUR",
        provider: "borsa_italiana",
        priceKey: "SWDA.ETF",
      }),
    ]);
  });

  it("resolves a BTP to its MOT key and proposes the government tax class", async () => {
    const [btp] = await scenarios.searchBtpByIsin(c);
    expect(btp).toMatchObject({
      type: "bond",
      provider: "borsa_italiana",
      priceKey: "IT0005547408.MOT",
    });
    expect(proposedTaxClass("bond", "IT0005547408", btp?.name ?? "")).toBe("government");
    expect(proposedTaxClass("etf", "IE00B4L5Y983", "iShares")).toBe("standard");
  });

  it("falls back to onvista on Xetra for a security not listed in Milan", async () => {
    expect(await scenarios.searchXetraEtfByIsin(c)).toEqual([
      expect.objectContaining({
        provider: "onvista",
        priceKey: "FUND/242988611@429795400",
        exchange: "Xetra",
        currency: "EUR",
      }),
    ]);
  });

  it("classifies a physical gold ETC as etc_etn and finds tickers and names", async () => {
    expect((await scenarios.searchEtcByIsin(c))[0]).toMatchObject({
      type: "etc_etn",
      priceKey: "SGLD.ETF",
    });
    expect((await scenarios.searchTicker(c))[0]).toMatchObject({
      type: "stock",
      priceKey: "LDO.MTA",
    });
    const byName = await scenarios.searchName(c);
    expect(byName.length).toBeGreaterThan(1);
    expect(byName[0]).toMatchObject({ isins: ["IE00BK5BQT80"], provider: null });
    expect(await scenarios.searchUnknown(c)).toEqual([]);
  });

  it("finds a BTP Valore bought at issue under its trading ISIN, keeping both", async () => {
    expect(await scenarios.searchBtpValore2032ByPlacementIsin(c)).toEqual([
      expect.objectContaining({
        type: "bond",
        isins: ["IT0005672024", "IT0005672016"],
        provider: "borsa_italiana",
        priceKey: "IT0005672024.MOT",
        exchange: "MOT",
        bond: expect.objectContaining({
          government: true,
          couponRate: "2.6",
          maturityDate: "2032-10-28",
        }),
      }),
    ]);
    // Here the trading ISIN comes first; the other neighbour is a bank's bond, not on MOT.
    expect(await scenarios.searchBtpValore2030ByPlacementIsin(c)).toEqual([
      expect.objectContaining({
        isins: ["IT0005594483", "IT0005594491"],
        priceKey: "IT0005594483.MOT",
        bond: expect.objectContaining({ couponRate: "3.35", maturityDate: "2030-05-14" }),
      }),
    ]);
  });

  it("parses about 10 years of daily closes as exact decimals, in date order", async () => {
    const bars = await scenarios.dailySwda(c);
    expect(bars.length).toBeGreaterThan(2400);
    expect(bars[0]).toEqual({ date: "2016-11-29", close: "40.81" });
    expect(bars.at(-1)).toEqual({ date: "2026-11-27", close: "127.17" });
    for (const [i, b] of bars.entries()) {
      expect(isCanonicalDecimal(b.close)).toBe(true);
      if (i > 0) expect(b.date > (bars[i - 1]?.date ?? "")).toBe(true);
    }
    expect((await scenarios.dailySwdaRecent(c))[0]?.date).toBe("2026-11-20");
    expect((await scenarios.dailyBtp(c)).at(-1)?.close).toBe("100.413");
  });

  it("normalises Borsa intraday times (Rome wall clock sent as UTC) to real instants", async () => {
    const bars = await scenarios.intradaySwda(c);
    // 09:05 in Rome in winter is 08:05 UTC.
    expect(bars[0]).toEqual({ at: "2026-11-27T08:05:00.000Z", price: "127.16" });
    expect(bars.at(-1)?.at).toBe("2026-11-27T16:36:00.000Z");
  });

  it("onvista daily and latest; matured bonds have no latest price", async () => {
    const bars = await scenarios.dailyOnvista(c);
    expect(bars[0]?.date).toBe("2023-08-10");
    expect(await scenarios.latestOnvista(c)).toEqual({
      price: "108.025",
      asOf: "2026-11-27T16:36:06.600Z",
    });
    expect(await scenarios.latestMaturedBot(c)).toBeNull();
  });

  it("ECB rates are units per euro as exact decimals; an empty period is not an error", async () => {
    const rates = await scenarios.fxUsd(c);
    expect(rates[0]).toEqual({ currency: "USD", date: "2016-11-29", rate: "1.0576" });
    expect(rates.length).toBeGreaterThan(2500);
    expect(await scenarios.fxUsdRecent(c)).toEqual([]);
  });

  it("an unrecorded request fails instead of reaching the network", async () => {
    await expect(c.borsa.daily("NOPE.ETF", "2026-11-01")).rejects.toThrow(/No fixture/);
  });
});

describe("time", () => {
  it("converts Rome wall-clock readings in both winter and summer time", () => {
    expect(romeWallClockToUtc(Date.UTC(2026, 10, 27, 9, 5)).toISOString()).toBe(
      "2026-11-27T08:05:00.000Z",
    );
    expect(romeWallClockToUtc(Date.UTC(2026, 6, 15, 17, 30)).toISOString()).toBe(
      "2026-07-15T15:30:00.000Z",
    );
  });

  it("knows when the market is open", () => {
    expect(isMarketOpen(new Date("2026-11-27T10:00:00Z"))).toBe(true); // Friday 11:00 Rome
    expect(isMarketOpen(new Date("2026-11-28T10:00:00Z"))).toBe(false); // Saturday
    expect(isMarketOpen(new Date("2026-11-27T19:00:00Z"))).toBe(false); // Friday 20:00 Rome
  });

  it("keeps the exact source text of JSON numbers", () => {
    expect(parseJsonExact('{"a":[0.1,127.10]}')).toEqual({ a: ["0.1", "127.10"] });
  });
});

describe("price service", () => {
  let db: Db;
  let now: Date;
  let http: ReturnType<typeof fixtureHttp>;
  let service: ReturnType<typeof priceService>;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await migrateToLatest(db);
    now = RECORDED_AT;
    http = fixtureHttp(FIXTURES);
    const c = clients(http);
    service = priceService({
      db,
      providers: { borsa_italiana: c.borsa, onvista: c.onvista },
      ecb: c.ecb,
      now: () => now,
    });
    await db
      .insertInto("users")
      .values({ username: "a", display_name: "a", password_hash: "x", created_at: "now" })
      .execute();
    await db
      .insertInto("portfolios")
      .values({ owner_id: 1, name: "P", created_at: "now" })
      .execute();
    await db
      .insertInto("assets")
      .values({
        type: "etf",
        name: "SWDA",
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "borsa_italiana",
        price_key: "SWDA.ETF",
        created_at: "now",
      })
      .execute();
    await db
      .insertInto("movements")
      .values({
        portfolio_id: 1,
        asset_id: 1,
        type: "buy",
        date: "2025-01-10",
        currency: "EUR",
        fx_rate: "1",
        quantity: "1",
        price: "100",
        fees: "0",
        created_at: "now",
        updated_at: "now",
      })
      .execute();
  });

  afterEach(async () => {
    await service.stop();
    await db.destroy();
  });

  it("downloads ~10 years of history on first add, then only what is missing", async () => {
    expect(await service.loadHistory(1)).toBeGreaterThan(2400);
    // Pretend the last week is missing: the next load asks only for it.
    await db.deleteFrom("daily_prices").where("date", ">=", "2026-11-20").execute();
    expect(await service.loadHistory(1)).toBe(6);
  });

  const closeOn = async (date: string) =>
    (
      await db
        .selectFrom("daily_prices")
        .select("close")
        .where("asset_id", "=", 1)
        .where("date", "=", date)
        .executeTakeFirst()
    )?.close;

  it("keeps the history complete without a client, and does not ask again when it is", async () => {
    await service.tick();
    expect(await closeOn("2026-11-27")).toBe("127.17");
    expect(await db.selectFrom("latest_prices").selectAll().execute()).toEqual([]);
    const count = http.requests.length;
    await service.tick();
    expect(http.requests).toHaveLength(count);
  });

  it("corrects a revised close and reloads everything when the source restated its history", async () => {
    await service.loadHistory(1);
    const set = (date: string, close: string) =>
      db.updateTable("daily_prices").set({ close }).where("date", "=", date).execute();
    await set("2026-11-25", "122.3"); // a small correction of 122.32
    await set("2025-01-10", "1"); // far away: a small correction does not touch it
    await db.deleteFrom("daily_prices").where("date", "=", "2026-11-27").execute();
    await service.loadHistory(1);
    expect(await closeOn("2026-11-25")).toBe("122.32");
    expect(await closeOn("2025-01-10")).toBe("1");
    await set("2026-11-25", "244.64"); // before a 2:1 split, say
    await service.loadHistory(1);
    expect(await closeOn("2025-01-10")).not.toBe("1");
    expect(await closeOn("2026-11-25")).toBe("122.32");
  });

  it("rescales closes older than a restated history", async () => {
    await service.loadHistory(1);
    // The whole stored history is twice the source's, and one close is older than what it gives.
    const rows = await db.selectFrom("daily_prices").selectAll().execute();
    for (const r of rows) {
      await db
        .updateTable("daily_prices")
        .set({ close: String(Number(r.close) * 2) })
        .where("date", "=", r.date)
        .execute();
    }
    await db
      .insertInto("daily_prices")
      .values({ asset_id: 1, date: "2016-01-04", close: "80" })
      .execute();
    await service.loadHistory(1);
    expect(await closeOn("2016-11-29")).toBe("40.81");
    expect(await closeOn("2016-01-04")).toBe("40");
  });

  it("a requested refresh runs even when one is in progress, and bars are fetched once", async () => {
    service.markPoll();
    const tick = service.tick();
    const requested = service.refreshNow([1]);
    await Promise.all([tick, requested]);
    const intraday = () => http.requests.filter((r) => r.body?.includes('"1mm"')).length;
    expect(intraday()).toBe(2);
    const [a, b] = await Promise.all([service.sessionBars([1]), service.sessionBars([1])]);
    expect(a.get(1)?.length).toBeGreaterThan(100);
    expect(b.get(1)).toEqual(a.get(1));
    expect(intraday()).toBe(2);
  });

  it("two requests for bars never fetched share one download", async () => {
    const [a, b] = await Promise.all([service.sessionBars([1]), service.sessionBars([1])]);
    expect(a.get(1)?.length).toBeGreaterThan(100);
    expect(b.get(1)).toEqual(a.get(1));
    expect(http.requests).toHaveLength(1);
  });

  it("never stores the current day's row as a close", async () => {
    now = new Date("2026-11-27T11:00:00Z"); // the fixture already has a row for this day
    await service.loadHistory(1);
    expect(await closeOn("2026-11-26")).toBe("125.85");
    expect(await closeOn("2026-11-27")).toBeUndefined();
  });

  it("stores the latest price with the time it refers to", async () => {
    await service.refreshNow();
    const row = await db.selectFrom("latest_prices").selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      price: "127.17",
      as_of: "2026-11-27T16:36:00.000Z",
      fetched_at: RECORDED_AT.toISOString(),
    });
  });

  it("downloads the ECB's short-term rate once, then only what is missing", async () => {
    await service.refreshNow();
    const rows = await db.selectFrom("risk_free_rates").selectAll().orderBy("date").execute();
    expect(rows[0]).toEqual({ date: "2019-10-01", rate: "-0.549" });
    expect(rows.length).toBeGreaterThan(1500);
    const asked = () => http.requests.filter((r) => r.url.includes("/EST/")).length;
    expect(asked()).toBe(1);
    // Asked again at once: not before half an hour, and then only from the day after the last.
    await service.refreshNow();
    expect(asked()).toBe(1);
  });

  it("refreshes only while a client has polled in the last few minutes", async () => {
    await service.tick();
    expect(await db.selectFrom("latest_prices").selectAll().execute()).toEqual([]);
    service.markPoll();
    await service.tick();
    expect(await db.selectFrom("latest_prices").selectAll().execute()).toHaveLength(1);
    const count = http.requests.length;
    // Market closed (Sunday evening): no new refresh within 30 minutes, even with a client.
    now = new Date(RECORDED_AT.getTime() + 60_000);
    service.markPoll();
    await service.tick();
    expect(http.requests).toHaveLength(count);
    // Six minutes without a poll: idle.
    now = new Date(RECORDED_AT.getTime() + 40 * 60_000);
    await service.tick();
    expect(http.requests).toHaveLength(count);
  });
});
