import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Headline numbers through the API, on domain.md examples A, B and C. */
describe("overview", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let lungo: number;
  let reddito: number;

  const asset = async (v: {
    type: "etf" | "stock" | "bond";
    currency?: string;
    manual?: boolean;
    name: string;
  }) =>
    (
      await ctx.db
        .insertInto("assets")
        .values({
          type: v.type,
          name: v.name,
          quote_currency: v.currency ?? "EUR",
          tax_class: v.type === "bond" ? "government" : "standard",
          maturity_date: v.type === "bond" ? "2030-03-01" : null,
          coupon_rate: v.type === "bond" ? "3" : null,
          coupon_frequency: v.type === "bond" ? 2 : null,
          price_provider: v.manual ? "manual" : "borsa_italiana",
          price_key: v.manual ? null : `${v.name}.ETF`,
          owner_id: v.manual ? 1 : null,
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

  const latest = (assetId: number, price: string, asOf = "2026-11-27T16:35:00.000Z") =>
    ctx.db
      .insertInto("latest_prices")
      .values({ asset_id: assetId, price, as_of: asOf, fetched_at: asOf })
      .execute();

  const trade = (portfolioId: number, assetId: number, t: Record<string, string>) =>
    anna({
      method: "POST",
      url: "/api/movements",
      payload: { portfolioId, assetId, currency: "EUR", fxRate: "1", fees: "0", ...t },
    });

  const get = async (q = "") => (await anna({ method: "GET", url: `/api/overview${q}` })).json();

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    lungo = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Lungo" } })
    ).json().id;
    reddito = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Reddito" } })
    ).json().id;

    // Example A in Lungo.
    const etf = await asset({ type: "etf", name: "ETFA" });
    await trade(lungo, etf, {
      type: "buy",
      date: "2025-01-10",
      quantity: "10",
      price: "100",
      fees: "5",
    });
    await trade(lungo, etf, {
      type: "buy",
      date: "2025-03-05",
      quantity: "5",
      price: "110",
      fees: "5",
    });
    await trade(lungo, etf, {
      type: "sell",
      date: "2025-06-02",
      quantity: "6",
      price: "120",
      fees: "5",
    });
    await latest(etf, "125");
    // Example C (buy only) in Reddito.
    const btp = await asset({ type: "bond", name: "BTP" });
    await trade(reddito, btp, {
      type: "buy",
      date: "2025-11-10",
      quantity: "10000",
      price: "98.5",
      fees: "5",
      accruedInterest: "58.01",
    });
    await latest(btp, "99.2", "2026-11-27T16:40:00.000Z");
  });
  afterEach(() => ctx.close());

  it("Example A: value, invested capital, gain, net deposits", async () => {
    const o = await get(`?portfolioId=${lungo}`);
    expect(o).toMatchObject({
      value: "1125",
      investedCapital: "936",
      gain: "189",
      netDeposits: "845",
      realisedGain: "91",
      pricesAsOf: "2026-11-27T16:35:00.000Z",
    });
    expect(o.gainPercent.slice(0, 8)).toBe("0.201923");
    // Total gain: the unrealised 189 plus the realised 91, on net deposits 845.
    expect(o.incomeReceived).toBe("0");
    expect(o.totalGain).toBe("280");
    expect(o.totalGainPercent.slice(0, 8)).toBe("0.331360");
    // Realised: 91 on the 624 the 6 sold units had cost (domain.md Example A).
    expect(o.realisedPercent.slice(0, 8)).toBe("0.145833");
    expect(o.positions).toEqual([
      expect.objectContaining({
        quantity: "9",
        totalCost: "936",
        averagePrice: "104",
        price: "125",
        value: "1125",
        gain: "189",
        priceSource: "latest",
      }),
    ]);
  });

  it("Example C: bond valued at the clean price, average as % of nominal", async () => {
    const o = await get(`?portfolioId=${reddito}`);
    expect(o).toMatchObject({ value: "9920", investedCapital: "9855", gain: "65" });
    expect(o.positions[0]).toMatchObject({ averagePrice: "98.55", price: "99.2", type: "bond" });
  });

  it("Total sums the portfolios and lists each one", async () => {
    const o = await get();
    expect(o).toMatchObject({
      value: "11045",
      investedCapital: "10791",
      gain: "254",
      netDeposits: "10700",
    });
    expect(o.pricesAsOf).toBe("2026-11-27T16:40:00.000Z");
    expect(o.portfolios).toEqual([
      expect.objectContaining({ name: "Lungo", value: "1125", gain: "189", positionCount: 1 }),
      expect.objectContaining({ name: "Reddito", value: "9920", gain: "65", positionCount: 1 }),
    ]);
    expect(o.positions.map((p: { value: string }) => p.value)).toEqual(["9920", "1125"]);
  });

  it("latent tax: 26% or 12.5% of each gain, losses never offset", async () => {
    // 189 × 26% + 65 × 12.5%.
    expect((await get()).latentTax).toBe("57.265");
    expect((await get(`?portfolioId=${reddito}`)).positions[0]).toMatchObject({
      taxClass: "government",
      latentTax: "8.125",
    });
    // Bought dearer in the other portfolio: a loss there (10 × 25) takes nothing away.
    const etf = (await get(`?portfolioId=${lungo}`)).positions[0].assetId;
    await trade(reddito, etf, { type: "buy", date: "2025-11-10", quantity: "10", price: "150" });
    const total = await get();
    expect(total.latentTax).toBe("57.265");
    expect(total.positions.find((p: { assetId: number }) => p.assetId === etf)).toMatchObject({
      gain: "-61",
      latentTax: "49.14",
    });
  });

  it("Example B: a USD stock at the latest ECB rate", async () => {
    const usd = await asset({ type: "stock", currency: "USD", name: "USDSTOCK" });
    const p = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "USA" } })
    ).json().id;
    await trade(p, usd, {
      type: "buy",
      date: "2025-02-03",
      quantity: "10",
      price: "150",
      fees: "2",
      currency: "USD",
      fxRate: "1.1",
    });
    await latest(usd, "200");
    await ctx.db
      .insertInto("fx_rates")
      .values({ currency: "USD", date: "2026-11-27", rate: "1.25" })
      .execute();
    const o = await get(`?portfolioId=${p}`);
    expect(o.value).toBe("1600");
    expect(o.gain.slice(0, 9)).toBe("234.36363");
    expect(o.positions[0]).toMatchObject({ fxRate: "1.25", currency: "USD" });
  });

  it("an asset without any provider price is valued at its latest trade price, flagged", async () => {
    const m = await asset({ type: "stock", manual: true, name: "Manuale" });
    const p = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Altro" } })
    ).json().id;
    await trade(p, m, { type: "buy", date: "2025-01-10", quantity: "4", price: "10" });
    await trade(p, m, { type: "buy", date: "2025-02-10", quantity: "1", price: "12" });
    const o = await get(`?portfolioId=${p}`);
    expect(o.positions[0]).toMatchObject({
      price: "12",
      priceSource: "trade",
      priceAsOf: null,
      value: "60",
    });
    expect(o.pricesAsOf).toBeNull();
  });

  it("another user sees nothing of it", async () => {
    expect(
      (await bruno({ method: "GET", url: `/api/overview?portfolioId=${lungo}` })).statusCode,
    ).toBe(404);
    const o = (await bruno({ method: "GET", url: "/api/overview" })).json();
    expect(o).toMatchObject({ value: "0", investedCapital: "0", positions: [], portfolios: [] });
  });
});
