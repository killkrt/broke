import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compositionService, countryCode } from "../src/prices/composition.ts";
import { fixtureHttp } from "../src/prices/http.ts";
import { FIXTURES, setup, type TestContext, userAgent } from "./helpers.ts";
import { clients, RECORDED_AT, scenarios } from "./price-scenarios.ts";

describe("composition data (recorded fixtures)", () => {
  const c = clients(fixtureHttp(FIXTURES));

  it("reads a fund's breakdown, a company's and an issuer's country", async () => {
    const swda = await scenarios.countriesSwda(c);
    expect(swda?.asOf).toBe("2026-10-30");
    expect(swda?.weights[0]).toEqual({ country: "US", percent: "70.23" });
    // Cash is listed among the countries: it is kept apart, as other.
    expect(swda?.weights.find((w) => w.country === "ZZ")).toBeDefined();
    expect(await scenarios.countryStock(c)).toEqual({
      asOf: null,
      weights: [{ country: "IT", percent: "100" }],
      mix: [],
      sectors: [],
      unknown: [],
    });
    expect((await scenarios.countryBond(c))?.weights[0]?.country).toBe("RO");
    expect(await scenarios.countryUnknown(c)).toBeNull();
    expect(await c.composition("etc_etn", "IE00B579F325")).toBeNull();
  });

  it("reads what a fund holds and its sectors from the same answer", async () => {
    const swda = await scenarios.countriesSwda(c);
    expect(swda?.mix).toEqual([
      { class: "equity", percent: "99.53" },
      { class: "cash", percent: "0.35" },
      { class: "other", percent: "0.12" },
    ]);
    expect(swda?.sectors).toContainEqual({ sector: "technology", percent: "36.95" });
    expect(swda?.sectors).toContainEqual({ sector: "cash", percent: "0.35" });
    expect(swda?.unknown).toEqual([]);

    const bonds = await scenarios.compositionBondEtf(c);
    expect(bonds?.mix).toEqual([
      { class: "bond", percent: "99.88" },
      { class: "cash", percent: "0.12" },
    ]);
    // Banks and insurers are both financials.
    expect(bonds?.sectors).toContainEqual({ sector: "financials", percent: "35.69" });
    expect(bonds?.sectors).toContainEqual({ sector: "other", percent: "22.54" });

    const mixed = await scenarios.compositionMultiAsset(c);
    expect(mixed?.mix).toEqual([
      { class: "equity", percent: "58.42" },
      { class: "bond", percent: "41.58" },
    ]);
    expect(mixed?.sectors).toEqual([]);

    // A sector fund's finer names fold into one group.
    const tech = await scenarios.compositionSectorEtf(c);
    expect(tech?.sectors.find((x) => x.sector === "technology")?.percent).toBe("99.83");
    expect(tech?.unknown).toEqual([]);

    // A gold ETC: the source publishes nothing.
    expect(await scenarios.compositionGoldEtc(c)).toBeNull();
  });

  it("maps German names, never guessing", () => {
    expect(["USA", "Großbritannien", "Südkorea", "Kayman Inseln"].map(countryCode)).toEqual([
      "US",
      "GB",
      "KR",
      "KY",
    ]);
    expect(countryCode("Barmittel")).toBe("ZZ");
    expect(countryCode("Euroland")).toBe("ZZ");
  });
});

describe("allocation", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let portfolio: number;
  let swda: number;

  const asset = async (type: "etf" | "stock" | "etc_etn", name: string, isin: string | null) => {
    const { id } = await ctx.db
      .insertInto("assets")
      .values({
        type,
        name,
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "borsa_italiana",
        price_key: `${name}.ETF`,
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    if (isin) await ctx.db.insertInto("asset_isins").values({ asset_id: id, isin }).execute();
    return id;
  };

  const buy = (portfolioId: number, assetId: number, quantity: string) =>
    anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId,
        assetId,
        type: "buy",
        date: "2025-01-10",
        quantity,
        price: "100",
        currency: "EUR",
        fxRate: "1",
        fees: "0",
      },
    });

  const get = async (q = "") => (await anna({ method: "GET", url: `/api/allocation${q}` })).json();

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    portfolio = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Lungo" } })
    ).json().id;
    swda = await asset("etf", "SWDA", "IE00B4L5Y983");
    const stock = await asset("stock", "ACME", "US0378331005");
    const gold = await asset("etc_etn", "GOLD", "IE00B579F325");
    await buy(portfolio, swda, "60");
    await buy(portfolio, stock, "30");
    await buy(portfolio, gold, "10");
  });
  afterEach(() => ctx.close());

  it("before any country data: the ISIN for stocks, unassigned for the rest", async () => {
    const a = await get();
    expect(a.total).toBe("10000");
    expect(a.byType.map((g: { key: string; share: string }) => [g.key, g.share])).toEqual([
      ["etf", "0.6"],
      ["stock", "0.3"],
      ["etc_etn", "0.1"],
    ]);
    expect(a.bySecurity[0]).toMatchObject({ assetId: swda, name: "SWDA", value: "6000" });
    expect(a.byArea.map((g: { key: string; value: string }) => [g.key, g.value])).toEqual([
      ["unassigned", "7000"],
      ["north_america", "3000"],
    ]);
  });

  it("country data arrives with the scheduler, once a week, and survives a failing source", async () => {
    await ctx.prices.service.tick();
    const a = await get();
    const north = a.byArea.find((g: { key: string }) => g.key === "north_america");
    // 60 at the last close (127.17) × 70.23%, plus the stock.
    expect(north.countries[0]).toMatchObject({ key: "US", value: "8358.68946" });
    const profiles = await ctx.db.selectFrom("asset_profiles").selectAll().execute();
    // The stock has no fixture: the failure leaves it due, the ETC is never asked for.
    expect(profiles).toEqual([
      { asset_id: swda, as_of: "2026-10-30", fetched_at: RECORDED_AT.toISOString() },
    ]);
  });

  it("renaming keeps the countries; another type asks for them again", async () => {
    await ctx.prices.service.tick();
    const admin = await userAgent(ctx, "capo", true);
    const patch = (type: string) =>
      admin({
        method: "PATCH",
        url: `/api/assets/${swda}`,
        payload: {
          type,
          name: "Nuovo nome",
          isins: ["IE00B4L5Y983"],
          ticker: "SWDA",
          taxClass: "standard",
        },
      });
    const known = async () =>
      (
        await ctx.db
          .selectFrom("asset_countries")
          .select("country")
          .where("asset_id", "=", swda)
          .execute()
      ).length;
    expect((await patch("etf")).statusCode).toBe(200);
    expect(await known()).toBeGreaterThan(10);
    expect((await patch("stock")).statusCode).toBe(200);
    expect(await known()).toBe(0);
  });

  it("stores classes and sectors with the countries, and logs an unknown name once", async () => {
    const warned: object[] = [];
    const answer = {
      asOf: "2026-10-30",
      weights: [{ country: "US", percent: "100" }],
      mix: [{ class: "equity" as const, percent: "99" }],
      sectors: [{ sector: "other" as const, percent: "99" }],
      unknown: ["Neue Branche"],
    };
    const service = compositionService({
      db: ctx.db,
      source: async (type) => (type === "etf" ? answer : null),
      now: () => RECORDED_AT,
      log: { info: () => {}, warn: (o: object) => warned.push(o) },
    });
    await service.refreshDue(() => false);
    const of = (table: "asset_mix" | "asset_sectors") =>
      ctx.db.selectFrom(table).selectAll().where("asset_id", "=", swda).execute();
    expect(await of("asset_mix")).toEqual([{ asset_id: swda, class: "equity", percent: "99" }]);
    expect(await of("asset_sectors")).toEqual([{ asset_id: swda, sector: "other", percent: "99" }]);
    await ctx.db.deleteFrom("asset_profiles").execute();
    await service.refreshDue(() => false);
    expect(warned.filter((w) => "name" in w)).toHaveLength(1);
  });

  it("an answer about a security corrected meanwhile is dropped", async () => {
    const service = compositionService({
      db: ctx.db,
      source: async (type) => {
        if (type !== "etf") return null;
        await ctx.db.updateTable("assets").set({ type: "stock" }).where("id", "=", swda).execute();
        return {
          asOf: null,
          weights: [{ country: "US", percent: "100" }],
          mix: [],
          sectors: [],
          unknown: [],
        };
      },
      now: () => RECORDED_AT,
      log: { info: () => {}, warn: () => {} },
    });
    await service.refreshDue(() => false);
    const rows = await ctx.db.selectFrom("asset_profiles").select("asset_id").execute();
    expect(rows.map((r) => r.asset_id)).not.toContain(swda);
  });

  it("by class: types, an ETF's mix, the user's own choice", async () => {
    const byClass = async (as = anna) =>
      (
        (await as({ method: "GET", url: "/api/allocation" })).json().byClass as {
          key: string;
          value: string;
        }[]
      ).map((g) => [g.key, g.value]);
    // No mix yet: the ETF is unassigned.
    expect(await byClass()).toEqual([
      ["unassigned", "6000"],
      ["equity", "3000"],
      ["commodity", "1000"],
    ]);
    await ctx.db
      .insertInto("asset_mix")
      .values([
        { asset_id: swda, class: "equity", percent: "99.53" },
        { asset_id: swda, class: "cash", percent: "0.35" },
        { asset_id: swda, class: "other", percent: "0.12" },
      ])
      .execute();
    expect(await byClass()).toEqual([
      ["equity", "8971.8"],
      ["commodity", "1000"],
      ["cash", "21"],
      ["other", "7.2"],
    ]);

    const choose = (as: typeof anna, cls: string | null, id = swda) =>
      as({ method: "PUT", url: `/api/assets/${id}/class`, payload: { class: cls } });
    const chosen = await choose(anna, "bond");
    expect(chosen.statusCode).toBe(200);
    expect(chosen.json()).toMatchObject({
      choice: "bond",
      classSource: "choice",
      classes: [{ key: "bond", percent: "100" }],
    });
    expect(await byClass()).toContainEqual(["bond", "6000"]);
    // Bruno's view of the same shared ETF is untouched, and his choice is his own.
    const his = await bruno({ method: "GET", url: `/api/assets/${swda}/composition` });
    expect(his.json()).toMatchObject({ choice: null, classSource: "published" });
    expect((await choose(bruno, "other")).statusCode).toBe(200);
    expect((await choose(anna, null)).json()).toMatchObject({
      choice: null,
      classSource: "published",
    });
    expect(await byClass()).toContainEqual(["equity", "8971.8"]);
    const rows = await ctx.db.selectFrom("asset_class_choices").selectAll().execute();
    expect(rows.map((r) => r.class)).toEqual(["other"]);
  });

  it("composition of one security: classes, areas, sectors; 404 for what the user cannot see", async () => {
    await ctx.db
      .insertInto("asset_profiles")
      .values({ asset_id: swda, as_of: "2026-10-30", fetched_at: "now" })
      .execute();
    await ctx.db
      .insertInto("asset_countries")
      .values([
        { asset_id: swda, country: "US", percent: "70" },
        { asset_id: swda, country: "JP", percent: "10" },
      ])
      .execute();
    await ctx.db
      .insertInto("asset_mix")
      .values({ asset_id: swda, class: "equity", percent: "99" })
      .execute();
    await ctx.db
      .insertInto("asset_sectors")
      .values([
        { asset_id: swda, sector: "technology", percent: "40" },
        { asset_id: swda, sector: "financials", percent: "20" },
      ])
      .execute();
    const res = await anna({ method: "GET", url: `/api/assets/${swda}/composition` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      asOf: "2026-10-30",
      choice: null,
      classSource: "published",
      classes: [
        { key: "equity", percent: "99" },
        { key: "other", percent: "1" },
      ],
      countrySource: "published",
      areas: [
        { key: "north_america", percent: "70", countries: [{ key: "US", percent: "70" }] },
        { key: "other", percent: "20", countries: [] },
        { key: "asia_pacific", percent: "10", countries: [{ key: "JP", percent: "10" }] },
      ],
      sectors: [
        { key: "other", percent: "40" },
        { key: "technology", percent: "40" },
        { key: "financials", percent: "20" },
      ],
      asked: true,
    });

    const mine = (
      await anna({
        method: "POST",
        url: "/api/assets",
        payload: { type: "stock", name: "Privata", currency: "EUR", taxClass: "standard" },
      })
    ).json().id;
    expect(
      (await bruno({ method: "GET", url: `/api/assets/${mine}/composition` })).statusCode,
    ).toBe(404);
    const put = await bruno({
      method: "PUT",
      url: `/api/assets/${mine}/class`,
      payload: { class: "bond" },
    });
    expect(put.statusCode).toBe(404);
    expect(await ctx.db.selectFrom("asset_class_choices").selectAll().execute()).toEqual([]);
  });

  it("is scoped to the owner's portfolios", async () => {
    expect((await bruno({ method: "GET", url: "/api/allocation" })).json().total).toBe("0");
    const res = await bruno({ method: "GET", url: `/api/allocation?portfolioId=${portfolio}` });
    expect(res.statusCode).toBe(404);
    expect((await get(`?portfolioId=${portfolio}`)).total).toBe("10000");
  });
});
