import { round } from "@broke/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Returns through the API. The numbers themselves are the engine's golden examples. */
describe("performance", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let one: number;
  let two: number;
  let etf: number;

  const portfolio = async (name: string) =>
    (await anna({ method: "POST", url: "/api/portfolios", payload: { name } })).json().id as number;

  const asset = async (name: string, currency = "EUR") =>
    (
      await ctx.db
        .insertInto("assets")
        .values({
          type: "etf",
          name,
          quote_currency: currency,
          tax_class: "standard",
          price_provider: "borsa_italiana",
          price_key: `${name}.ETF`,
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

  const closes = (id: number, list: Record<string, string>) =>
    ctx.db
      .insertInto("daily_prices")
      .values(Object.entries(list).map(([date, close]) => ({ asset_id: id, date, close })))
      .execute();

  const post = async (payload: Record<string, unknown>) => {
    const res = await anna({
      method: "POST",
      url: "/api/movements",
      payload: { assetId: etf, currency: "EUR", fxRate: "1", fees: "0", ...payload },
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  };

  const get = async (q: string) =>
    (await anna({ method: "GET", url: `/api/performance?${q}` })).json().performance;

  beforeEach(async () => {
    // Sunday: the last session is Friday 2026-11-27.
    ctx = await setup({ now: () => new Date("2026-11-29T20:00:00Z") });
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    one = await portfolio("Uno");
    two = await portfolio("Due");
    etf = await asset("ETF");
    await closes(etf, {
      "2025-01-06": "100",
      "2025-12-31": "110",
      "2026-10-29": "112",
      "2026-11-20": "118",
      "2026-11-26": "119",
      "2026-11-27": "120",
    });
    await ctx.db
      .insertInto("latest_prices")
      .values({
        asset_id: etf,
        price: "121",
        as_of: "2026-11-27T16:36:00.000Z",
        fetched_at: "2026-11-27T16:50:00.000Z",
      })
      .execute();
    await post({ portfolioId: one, type: "buy", date: "2025-01-06", quantity: "10", price: "100" });
  });
  afterEach(() => ctx.close());

  it("every horizon starts from the right close and ends at the latest price", async () => {
    const start = async (h: string) => {
      const p = await get(`portfolioId=${one}&horizon=${h}`);
      expect(p.endValue).toBe("1210"); // the latest quote replaces Friday's close
      return [p.start, p.startValue, p.change];
    };
    expect(await start("1d")).toEqual(["2026-11-26", "1190", "20"]); // Friday's session
    expect(await start("1w")).toEqual(["2026-11-22", "1180", "30"]);
    expect(await start("1m")).toEqual(["2026-10-29", "1120", "90"]);
    expect(await start("ytd")).toEqual(["2025-12-31", "1100", "110"]);
    expect(await start("1y")).toEqual(["2025-11-29", "1000", "210"]);
    expect(await start("max")).toEqual(["2025-01-05", "0", "210"]);
  });

  it("TWR ignores deposits, XIRR only from one year on", async () => {
    await post({ portfolioId: one, type: "buy", date: "2026-11-23", quantity: "10", price: "118" });
    const month = await get(`portfolioId=${one}&horizon=1m`);
    expect(round(month.twr, 10)).toBe("0.0803571429"); // 121 / 112 − 1
    expect(month.change).toBe("120"); // 10 × 9 + 10 × 3
    expect(month.xirr).toBeNull();
    expect(month.barUnit).toBe("day");
    const max = await get(`portfolioId=${one}&horizon=max`);
    expect(max.xirr).not.toBeNull();
    expect(max.barUnit).toBe("month");
    expect(max.points).toHaveLength(693);
  });

  it("custom range, and nothing to show before the first movement", async () => {
    const p = await get(`portfolioId=${one}&horizon=custom&from=2025-12-31&to=2026-11-20`);
    expect(p).toMatchObject({ start: "2025-12-31", end: "2026-11-20", change: "80" });
    expect(await get("horizon=custom&from=2020-01-01&to=2020-12-31")).toBeNull();
    const bad = await anna({
      method: "GET",
      url: "/api/performance?horizon=custom&from=2026-02-01&to=2026-01-01",
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: "invalid_range" });
  });

  it("the Total is computed on the summed series and a change is seen at once", async () => {
    expect((await get("horizon=max")).endValue).toBe("1210");
    await post({ portfolioId: two, type: "buy", date: "2026-11-26", quantity: "5", price: "119" });
    const total = await get("horizon=max");
    expect(total.endValue).toBe("1815");
    expect(total.change).toBe("220"); // 210 + 5 × 2
    expect((await get(`portfolioId=${two}&horizon=max`)).change).toBe("10");
  });

  it("the last point equals the value of the overview, splits and currencies included", async () => {
    const usd = await asset("USD", "USD");
    await ctx.db
      .insertInto("fx_rates")
      .values([{ currency: "USD", date: "2026-11-26", rate: "1.16" }])
      .execute();
    // No price at all: valued at its last trade, carried across the split.
    await post({
      portfolioId: one,
      assetId: usd,
      type: "buy",
      date: "2026-03-02",
      quantity: "10",
      price: "58",
      currency: "USD",
      fxRate: "1.1",
    });
    await post({
      portfolioId: one,
      assetId: usd,
      type: "split",
      date: "2026-06-01",
      splitNew: "2",
      splitOld: "1",
    });
    const overview = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(overview.value).toBe("1710"); // 1 210 + 20 × 29 / 1.16
    expect((await get("horizon=max")).endValue).toBe("1710");
  });

  it("a newer close replaces a stale quote in the overview too", async () => {
    await closes(etf, { "2026-11-28": "125" });
    const overview = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(overview.value).toBe("1250");
    expect((await get("horizon=max")).endValue).toBe("1250");
  });

  it("the day chart: last session by minute, ending at the value now", async () => {
    // SWDA has recorded intraday bars for Friday 2026-11-27; its quote arrives with them.
    const swda = await asset("SWDA");
    await closes(swda, { "2026-11-26": "125.85", "2026-11-27": "127.17" });
    await post({
      portfolioId: two,
      assetId: swda,
      type: "buy",
      date: "2026-11-02",
      quantity: "10",
      price: "120",
    });
    const res = await anna({
      method: "GET",
      url: `/api/performance?portfolioId=${two}&horizon=1d`,
    });
    const { performance, session } = res.json();
    expect(performance).toMatchObject({ start: "2026-11-26", change: "13.2", endValue: "1271.7" });
    expect(session).toMatchObject({ date: "2026-11-27", baseline: "1258.5" });
    expect(session.points[0]).toEqual({
      at: "2026-11-27T08:05:00.000Z",
      value: "1271.6",
      twr: "0.010409",
    });
    expect(session.points.at(-1)).toEqual({
      at: "2026-11-27T16:36:00.000Z",
      value: "1271.7",
      twr: round(performance.twr, 6),
    });
    // Selling most of it during the session: the return chart still ends at the return of the day.
    await post({
      portfolioId: two,
      assetId: swda,
      type: "sell",
      date: "2026-11-27",
      quantity: "9",
      price: "127",
    });
    const sold = (
      await anna({ method: "GET", url: `/api/performance?portfolioId=${two}&horizon=1d` })
    ).json();
    expect(sold.session.points.at(-1).twr).toBe(round(sold.performance.twr, 6));
    // The ETF of this test has no recorded bars: no chart, only the change.
    const plain = await anna({
      method: "GET",
      url: `/api/performance?portfolioId=${one}&horizon=1d`,
    });
    expect(plain.json()).toMatchObject({ performance: { change: "20" }, session: null });
  });

  it("a manual price entered today does not add a point in the future of the day chart", async () => {
    const swda = await asset("SWDA");
    await closes(swda, { "2026-11-26": "125.85" });
    const mine = (
      await ctx.db
        .insertInto("assets")
        .values({
          type: "etf",
          name: "Manuale",
          quote_currency: "EUR",
          tax_class: "standard",
          price_provider: "manual",
          owner_id: 1,
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    const buy = { portfolioId: two, type: "buy", date: "2026-11-02", quantity: "1", price: "100" };
    await post({ ...buy, assetId: swda });
    await post({ ...buy, assetId: mine });
    await anna({
      method: "PUT",
      url: `/api/assets/${mine}/prices/2026-11-27`,
      payload: { price: "110" },
    });
    const { session } = (
      await anna({ method: "GET", url: `/api/performance?portfolioId=${two}&horizon=1d` })
    ).json();
    expect(session.points.at(-1).at).toBe("2026-11-27T16:36:00.000Z");
    expect(session.points.at(-1).value).toBe("237.17");
  });

  it("is scoped by owner", async () => {
    const other = await bruno({
      method: "GET",
      url: `/api/performance?portfolioId=${one}&horizon=max`,
    });
    expect(other.statusCode).toBe(404);
    const own = await bruno({ method: "GET", url: "/api/performance?horizon=max" });
    expect(own.json()).toEqual({ performance: null, session: null, benchmark: null });
    expect((await ctx.app.inject({ url: "/api/performance?horizon=max" })).statusCode).toBe(401);
  });
});
