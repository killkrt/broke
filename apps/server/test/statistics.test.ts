import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Statistics through the API. The numbers themselves are the engine's golden Example Q. */
describe("statistics", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let one: number;
  let two: number;
  let a: number;
  let b: number;

  const portfolio = async (name: string) =>
    (await anna({ method: "POST", url: "/api/portfolios", payload: { name } })).json().id as number;

  const asset = async (name: string) =>
    (
      await ctx.db
        .insertInto("assets")
        .values({
          type: "etf",
          name,
          quote_currency: "EUR",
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
      payload: { currency: "EUR", fxRate: "1", fees: "0", ...payload },
    });
    expect(res.statusCode).toBe(201);
  };

  const get = async (q: string, as = anna) =>
    (await as({ method: "GET", url: `/api/statistics?${q}` })).json().statistics;

  beforeEach(async () => {
    ctx = await setup({ now: () => new Date("2026-11-29T20:00:00Z") });
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    one = await portfolio("Uno");
    two = await portfolio("Due");
    a = await asset("Alfa");
    b = await asset("Beta");
    await closes(a, { "2025-01-06": "100", "2025-12-31": "110", "2026-11-27": "120" });
    await closes(b, { "2025-06-02": "50", "2026-11-27": "40" });
    await ctx.db
      .insertInto("latest_prices")
      .values({
        asset_id: a,
        price: "121",
        as_of: "2026-11-27T16:36:00.000Z",
        fetched_at: "2026-11-27T16:50:00.000Z",
      })
      .execute();
    const buy = { type: "buy" };
    await post({
      ...buy,
      portfolioId: one,
      assetId: a,
      date: "2025-01-06",
      quantity: "10",
      price: "100",
    });
    await post({
      ...buy,
      portfolioId: two,
      assetId: a,
      date: "2025-12-31",
      quantity: "5",
      price: "110",
      fees: "1",
    });
    await post({
      ...buy,
      portfolioId: two,
      assetId: b,
      date: "2025-06-02",
      quantity: "20",
      price: "50",
    });
    await post({
      portfolioId: one,
      type: "tax",
      date: "2026-03-31",
      taxKind: "stamp_duty",
      amount: "3",
    });
  });
  afterEach(() => ctx.close());

  it("the Total takes one security across portfolios", async () => {
    const st = await get("horizon=max");
    expect(st.start).toBe("2025-01-05");
    expect(st.end).toBe("2026-11-29");
    expect(
      st.securities.map((s: { name: string; contribution: string }) => [s.name, s.contribution]),
    ).toEqual([
      ["Alfa", "264"], // 10 × 21 + 5 × 121 − 551
      ["Beta", "-200"],
    ]);
    expect(st.gain).toMatchObject({ fees: "-1", net: "61", taxes: "-3" });
    expect(st.fees).toBe("1");
    expect(st.counts).toEqual({
      buys: 3,
      sells: 0,
      income: 0,
      held: 2,
      firstMovement: "2025-01-06",
    });
    expect(st.concentration.count).toBe(2);
    expect(st.years.map((y: { year: number }) => y.year)).toEqual([2025, 2026]);
    expect(st.years[0].months).toHaveLength(12);
    expect(st.years[1].months[11]).toBeNull();
    expect(st.benchmarkName).toBeNull();
    expect(st.deposits.unit).toBe("month");
  });

  it("one portfolio, a horizon, and the benchmark year by year", async () => {
    const ytd = await get(`portfolioId=${one}&horizon=ytd`);
    expect(ytd.start).toBe("2025-12-31");
    expect(ytd.securities).toHaveLength(1);
    expect(ytd.gain.net).toBe("107"); // 10 × (121 − 110) − 3
    expect(ytd.years).toHaveLength(2); // always the whole history

    const put = await anna({ method: "PUT", url: "/api/benchmark", payload: { assetId: b } });
    expect(put.statusCode).toBe(200);
    const total = await get("horizon=1y");
    expect(total.benchmarkName).toBe("Beta");
    expect(total.years.map((y: { benchmark: string | null }) => y.benchmark)).toEqual([
      "0",
      "-0.2",
    ]);
  });

  it("risk figures need the rates and the benchmark; the rolling return a year of history", async () => {
    const bare = await get("horizon=max");
    expect(bare.risk).toEqual({
      riskFreeMean: null,
      sharpe: null,
      sortino: null,
      benchmarkDays: 0,
      beta: null,
      correlation: null,
    });
    // The first day with twelve months behind it: a year after the day before the first movement.
    expect(bare.rolling[0].date).toBe("2026-01-05");
    expect(bare.rolling.at(-1).date).toBe("2026-11-29");
    expect(bare.rolling.every((p: { benchmark: string | null }) => p.benchmark === null)).toBe(
      true,
    );
    // Portfolio "Uno" holds 10 Alfa alone: 110 at the end of 2025, 121 now, and 100 a year before
    // both the first rolling day and (closes carried forward) today.
    const uno = await get(`portfolioId=${one}&horizon=max`);
    expect(uno.rolling[0]).toEqual({ date: "2026-01-05", return: "0.1", benchmark: null });
    expect(uno.rolling.at(-1)).toMatchObject({ return: "0.21" });

    await ctx.db
      .insertInto("risk_free_rates")
      .values([
        { date: "2025-01-02", rate: "3" },
        { date: "2026-01-02", rate: "2" },
      ])
      .execute();
    await ctx.db
      .insertInto("daily_prices")
      .values([
        { asset_id: b, date: "2025-01-03", close: "45" },
        { asset_id: b, date: "2026-06-30", close: "44" },
      ])
      .execute();
    const put = await anna({
      method: "PUT",
      url: `/api/benchmark?portfolioId=${one}`,
      payload: { assetId: b },
    });
    expect(put.statusCode).toBe(200);
    const st = await get(`portfolioId=${one}&horizon=max`);
    // 361 days at 3%, then 332 at 2%.
    expect(st.risk.riskFreeMean).toBe("0.025209");
    expect(Number(st.risk.sharpe)).toBeGreaterThan(0);
    expect(Number(st.risk.sortino)).toBeGreaterThan(0);
    expect(st.risk.benchmarkDays).toBe(st.marketDays);
    expect(Number(st.risk.correlation)).toBeGreaterThanOrEqual(-1);
    expect(Number(st.risk.correlation)).toBeLessThanOrEqual(1);
    expect(st.risk.beta).not.toBeNull();
    // The benchmark's twelve months beside the portfolio's: 50 a year before, 40 now.
    expect(st.rolling.at(-1)).toMatchObject({ return: "0.21", benchmark: "-0.2" });
    // A month has fewer than 20 market days: the mean rate alone.
    const month = await get(`portfolioId=${one}&horizon=custom&from=2026-11-10&to=2026-11-29`);
    expect(month.risk).toMatchObject({ riskFreeMean: "0.02", sharpe: null, beta: null });
  });

  it("correlation between the securities held: provider prices, today's weights", async () => {
    // Two closes each say nothing: give both a price on every weekday of November 2026.
    const rows: { asset_id: number; date: string; close: string }[] = [];
    for (let day = 2; day <= 26; day++) {
      const date = `2026-11-${String(day).padStart(2, "0")}`;
      if ([0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())) continue;
      // Alfa climbs and wobbles; Beta wobbles the other way.
      rows.push({ asset_id: a, date, close: String(118 + (day % 3)) });
      rows.push({ asset_id: b, date, close: String(41 - (day % 3) * 0.5) });
    }
    await ctx.db.insertInto("daily_prices").values(rows).execute();
    const st = await get("horizon=custom&from=2026-10-30&to=2026-11-29");
    const c = st.correlation;
    expect(c.from).toBe("2026-10-30");
    expect(c.days).toBe(20);
    expect(c.items.map((i: { name: string }) => i.name)).toEqual(["Alfa", "Beta"]);
    expect(c.leftOut).toBe(0);
    expect(c.covered).toBe("1");
    expect(Number(c.items[0].weight) + Number(c.items[1].weight)).toBeCloseTo(1, 5);
    expect(Number(c.items[0].riskShare) + Number(c.items[1].riskShare)).toBeCloseTo(1, 5);
    expect(c.matrix[0][0]).toBeNull();
    expect(c.matrix[0][1]).toBe(c.matrix[1][0]);
    expect(Number(c.matrix[0][1])).toBeLessThan(0);
    expect(c.average).toBe(c.matrix[0][1]);
    // One security alone, or a horizon that is too short: nothing.
    expect((await get(`portfolioId=${one}&horizon=max`)).correlation).toBeNull();
    expect((await get("horizon=custom&from=2026-11-20&to=2026-11-29")).correlation).toBeNull();
    // A security priced by hand is left out, and said so.
    await ctx.db
      .updateTable("assets")
      .set({ price_provider: "manual" })
      .where("id", "=", b)
      .execute();
    expect((await get("horizon=custom&from=2026-10-30&to=2026-11-29")).correlation).toBeNull();
  });

  it("a range past today or before the first movement is the same horizon", async () => {
    const a = await get("horizon=custom&from=2020-01-01&to=2030-01-01");
    const b = await get("horizon=max");
    expect(a).toEqual(b);
  });

  it("owner scoping, ranges and nothing to show", async () => {
    expect(
      (await bruno({ method: "GET", url: `/api/statistics?portfolioId=${one}&horizon=max` }))
        .statusCode,
    ).toBe(404);
    expect(await get("horizon=max", bruno)).toBeNull();
    const bad = await anna({
      method: "GET",
      url: "/api/statistics?horizon=custom&from=2026-02-01&to=2026-01-01",
    });
    expect(bad.statusCode).toBe(400);
    expect(await get("horizon=custom&from=2020-01-01&to=2020-12-31")).toBeNull();
  });
});
