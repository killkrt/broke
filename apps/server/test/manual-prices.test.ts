import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("manual prices", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let asset: number;
  let pf: number;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    pf = (await anna({ method: "POST", url: "/api/portfolios", payload: { name: "P" } })).json().id;
    const created = await anna({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "bond",
        name: "Corporate 4% 2029",
        isins: [],
        ticker: null,
        exchange: "EuroTLX",
        currency: "EUR",
        taxClass: "standard",
        maturityDate: "2029-06-30",
        couponRate: "4",
        couponFrequency: 1,
        provider: null,
        priceKey: null,
      },
    });
    asset = created.json().id;
    await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: pf,
        type: "buy",
        assetId: asset,
        date: "2025-01-10",
        quantity: "5000",
        price: "97",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
      },
    });
  });
  afterEach(() => ctx.close());

  const put = (date: string, price: string, as = anna) =>
    as({ method: "PUT", url: `/api/assets/${asset}/prices/${date}`, payload: { price } });
  const position = async () =>
    (await anna({ method: "GET", url: "/api/overview" })).json().positions[0];

  it("values the position at the newest manual price", async () => {
    expect((await position()).priceSource).toBe("trade");
    expect((await put("2026-11-20", "101.5")).statusCode).toBe(200);
    expect((await put("2026-10-01", "99")).statusCode).toBe(200);
    expect(await position()).toMatchObject({
      priceSource: "manual",
      price: "101.5",
      value: "5075",
    });
    expect((await put("2026-11-20", "102")).statusCode).toBe(200);
    expect((await position()).price).toBe("102");
    const del = await anna({ method: "DELETE", url: `/api/assets/${asset}/prices/2026-11-20` });
    expect(del.statusCode).toBe(204);
    expect(await position()).toMatchObject({ priceSource: "manual", price: "99" });
    const list = (await anna({ method: "GET", url: `/api/assets/${asset}/prices` })).json();
    expect(list).toEqual([{ date: "2026-10-01", price: "99" }]);
    await anna({ method: "DELETE", url: `/api/assets/${asset}/prices/2026-10-01` });
    expect((await position()).priceSource).toBe("trade");
    // A manual price is not a provider update: no "last update" time.
    expect((await anna({ method: "GET", url: "/api/overview" })).json().pricesAsOf).toBeNull();
  });

  it("refuses other users, provider assets, future dates and non-positive prices", async () => {
    expect((await put("2026-11-20", "100", bruno)).statusCode).toBe(404);
    expect((await put("2999-01-01", "100")).json().error).toBe("date_in_future");
    expect((await put("2026-11-20", "0")).statusCode).toBe(400);
    const shared = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type: "etf",
        name: "S",
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "borsa_italiana",
        price_key: "S.ETF",
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const r = await anna({
      method: "PUT",
      url: `/api/assets/${shared.id}/prices/2026-11-20`,
      payload: { price: "1" },
    });
    expect(r.json().error).toBe("manual_asset_not_found");
  });
});
