import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Calendar through the API, on domain.md Example N. The rules are the engine's golden examples. */
describe("calendar", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let one: number;
  let two: number;
  let stock: number;
  let btp: number;

  const asset = async (type: "stock" | "bond", name: string, currency = "EUR") =>
    (
      await ctx.db
        .insertInto("assets")
        .values({
          type,
          name,
          quote_currency: currency,
          tax_class: type === "bond" ? "government" : "standard",
          maturity_date: type === "bond" ? "2030-03-01" : null,
          coupon_rate: type === "bond" ? "3" : null,
          coupon_frequency: type === "bond" ? 2 : null,
          price_provider: "borsa_italiana",
          price_key: `${name}.X`,
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

  const post = async (portfolioId: number, assetId: number, payload: Record<string, unknown>) => {
    const res = await anna({
      method: "POST",
      url: "/api/movements",
      payload: { portfolioId, assetId, currency: "EUR", fxRate: "1", ...payload },
    });
    expect(res.statusCode, res.body).toBe(201);
  };
  const buy = (p: number, a: number, date: string, quantity: string, price: string, more = {}) =>
    post(p, a, { type: "buy", date, quantity, price, fees: "0", ...more });
  const income = (
    p: number,
    a: number,
    type: string,
    date: string,
    grossAmount: string,
    taxWithheld: string,
    more = {},
  ) => post(p, a, { type, date, grossAmount, taxWithheld, ...more });

  const get = async (q = "") => (await anna({ method: "GET", url: `/api/calendar${q}` })).json();

  beforeEach(async () => {
    ctx = await setup({ now: () => new Date("2026-11-30T12:00:00Z") });
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    const portfolio = async (name: string) =>
      (await anna({ method: "POST", url: "/api/portfolios", payload: { name } })).json().id;
    one = await portfolio("Uno");
    two = await portfolio("Due");
    stock = await asset("stock", "ACME");
    btp = await asset("bond", "BTP");
    await buy(one, stock, "2025-06-02", "100", "10");
    await income(one, stock, "dividend", "2025-11-20", "40", "10.4");
    await income(one, stock, "dividend", "2026-05-20", "50", "13");
    await post(one, stock, { type: "split", date: "2026-07-01", splitNew: "2", splitOld: "1" });
    await buy(one, stock, "2026-09-01", "50", "6");
    await buy(two, btp, "2025-11-10", "10000", "98.5", { fees: "5", accruedInterest: "58.01" });
    await income(two, btp, "coupon", "2026-03-01", "150", "18.75");
    await income(two, btp, "coupon", "2026-09-01", "150", "18.75");
  });
  afterEach(() => ctx.close());

  it("Example N: receipts, maturities, income per year", async () => {
    const c = await get();
    expect(
      c.receipts.map((e: Record<string, unknown>) => [e.date, e.kind, e.name, e.net, e.estimate]),
    ).toEqual([
      ["2027-03-01", "coupon", "BTP", "131.25", false],
      ["2027-05-20", "dividend", "ACME", "46.25", true],
      ["2027-09-01", "coupon", "BTP", "131.25", false],
    ]);
    expect(c.redemptions).toMatchObject([{ date: "2030-03-01", net: "10000", assetId: btp }]);
    expect(c.years).toEqual([
      { year: 2026, dividends: "37", coupons: "262.5", accrued: "0", total: "299.5" },
      { year: 2025, dividends: "29.6", coupons: "0", accrued: "-58.01", total: "-28.41" },
    ]);
    const o = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(o.incomeReceived).toBe("271.09");
  });

  it("Example N continued: months, expected yield, maturities per year", async () => {
    // Today's prices of the example: the stock at 6.50, the BTP at 99.20.
    await ctx.db
      .insertInto("daily_prices")
      .values([
        { asset_id: stock, date: "2026-11-27", close: "6.5" },
        { asset_id: btp, date: "2026-11-27", close: "99.2" },
      ])
      .execute();
    const c = await get();
    expect(c.months).toHaveLength(24);
    expect([c.months[0].month, c.months[23].month]).toEqual(["2025-12", "2027-11"]);
    const filled = c.months.filter(
      (m: Record<string, string>) => m.dividends !== "0" || m.coupons !== "0" || m.expected !== "0",
    );
    expect(filled).toEqual([
      { month: "2026-03", dividends: "0", coupons: "131.25", expected: "0" },
      { month: "2026-05", dividends: "37", coupons: "0", expected: "0" },
      { month: "2026-09", dividends: "0", coupons: "131.25", expected: "0" },
      { month: "2027-03", dividends: "0", coupons: "0", expected: "131.25" },
      { month: "2027-05", dividends: "0", coupons: "0", expected: "46.25" },
      { month: "2027-09", dividends: "0", coupons: "0", expected: "131.25" },
    ]);
    expect(c.received).toBe("299.5");
    expect(c.expected).toBe("308.75");
    expect(c.yieldOnCost).toBe("0.027678");
    expect(c.yieldOnValue).toBe("0.026743");
    expect(c.maturities).toEqual([{ year: 2030, amount: "10000", count: 1 }]);
    // One portfolio: its own receipts over its own capital.
    const uno = await get(`?portfolioId=${one}`);
    expect(uno.expected).toBe("46.25");
    expect(uno.yieldOnCost).toBe("0.035577");
    expect(uno.maturities).toEqual([]);
  });

  it("adds up the same event of two portfolios; one portfolio has its own", async () => {
    await buy(one, btp, "2026-10-01", "5000", "99");
    const total = await get();
    expect(total.receipts[0]).toMatchObject({ date: "2027-03-01", gross: "225", net: "196.875" });
    expect(total.receipts).toHaveLength(3);
    expect(total.redemptions).toMatchObject([{ net: "15000" }]);
    const mine = await get(`?portfolioId=${one}`);
    expect(mine.receipts[0]).toMatchObject({ gross: "75" });
    expect(mine.years[0].coupons).toBe("0");
  });

  it("a dividend in another currency uses today's rate of that currency", async () => {
    const usd = await asset("stock", "USACME", "USD");
    await ctx.db
      .insertInto("fx_rates")
      .values([
        { currency: "USD", date: "2026-02-02", rate: "1.1" },
        { currency: "USD", date: "2026-11-27", rate: "1.25" },
      ])
      .execute();
    await buy(one, usd, "2026-01-05", "10", "50", { currency: "USD", fxRate: "1.1" });
    await income(one, usd, "dividend", "2026-02-02", "25", "5", { currency: "USD", fxRate: "1.1" });
    const row = (await get()).receipts.find((e: { assetId: number }) => e.assetId === usd);
    expect(row).toMatchObject({ date: "2027-02-02", gross: "20", withheld: "4", net: "16" });
  });

  it("a currency the ECB does not publish uses the rate of its last movement", async () => {
    await income(one, stock, "dividend", "2026-07-10", "1000", "210", {
      currency: "TWD",
      fxRate: "35",
    });
    const row = (await get()).receipts.find((e: { date: string }) => e.date === "2027-07-10");
    // 200 shares before it, 250 now: 790 / 35 × 250 / 200.
    expect(Number(row.net)).toBeCloseTo(28.2143, 4);
  });

  it("is scoped to the owner, and empty without movements", async () => {
    const own = (await bruno({ method: "GET", url: "/api/calendar" })).json();
    expect(own).toMatchObject({
      receipts: [],
      redemptions: [],
      years: [],
      months: [],
      received: "0",
      expected: "0",
      yieldOnCost: null,
      yieldOnValue: null,
      maturities: [],
    });
    const other = await bruno({ method: "GET", url: `/api/calendar?portfolioId=${one}` });
    expect(other.statusCode).toBe(404);
  });
});
