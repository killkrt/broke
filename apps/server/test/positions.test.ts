import { readFileSync } from "node:fs";
import { round } from "@broke/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** The engine's golden values (domain.md Examples Q and U), computed independently. */
const golden = JSON.parse(
  readFileSync(
    new URL("../../../packages/domain/test/fixtures/charts.json", import.meta.url),
    "utf8",
  ),
);

/** Charts of single securities through the API, on Example Q's data. */
describe("positions", () => {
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

  beforeEach(async () => {
    ctx = await setup({ now: () => new Date("2026-02-06T20:00:00Z") });
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    one = await portfolio("Uno");
    two = await portfolio("Due");
    a = await asset("A");
    b = await asset("B");
    await closes(a, {
      "2025-12-22": "100",
      "2025-12-23": "101",
      "2025-12-29": "98",
      "2025-12-31": "99.5",
      "2026-01-05": "95",
      "2026-01-07": "96",
      "2026-01-12": "97.5",
      "2026-01-19": "101",
      "2026-01-26": "103",
      "2026-01-28": "104",
      "2026-02-02": "102",
      "2026-02-05": "105",
    });
    await closes(b, {
      "2026-01-02": "50",
      "2026-01-09": "47",
      "2026-01-16": "45.5",
      "2026-01-23": "48",
      "2026-01-30": "49",
      "2026-02-04": "51",
    });
    const etf = { portfolioId: one, assetId: a };
    await post({
      ...etf,
      type: "buy",
      date: "2025-12-22",
      quantity: "10",
      price: "100",
      fees: "2",
    });
    await post({ ...etf, type: "buy", date: "2026-01-07", quantity: "5", price: "96", fees: "1" });
    await post({
      ...etf,
      type: "sell",
      date: "2026-01-28",
      quantity: "6",
      price: "104",
      fees: "1.5",
    });
    await post({
      portfolioId: two,
      assetId: b,
      type: "buy",
      date: "2026-01-02",
      quantity: "20",
      price: "50",
      fees: "2",
    });
  });
  afterEach(() => ctx.close());

  const chart = async (q: string, as = anna) =>
    (await as({ method: "GET", url: `/api/positions/chart?${q}` })).json().chart;
  const r8 = (v: string | null) => (v === null ? null : round(v, 8));

  it("price, average cost and trades of ETF A, as in the golden example", async () => {
    const got = await chart(`assetId=${a}&portfolioId=${one}&horizon=max`);
    expect(got.unit).toBe("eur");
    expect(got.points).toEqual(
      golden.A.points.map(
        (p: { date: string; price: string; average: string; stale: boolean }) => ({
          ...p,
          price: r8(p.price),
          average: r8(p.average),
        }),
      ),
    );
    expect(got.trades).toEqual(
      golden.A.trades.map((t: { price: string }) => ({ ...t, price: r8(t.price) })),
    );
    // The Total has it in one portfolio only: the same chart.
    expect(await chart(`assetId=${a}&horizon=max`)).toEqual(got);
  });

  it("a horizon cuts points and trades; a custom one ends where asked", async () => {
    const month = await chart(`assetId=${a}&horizon=1m`);
    expect(month.points[0].date).toBe("2026-01-06");
    expect(month.trades.map((t: { date: string }) => t.date)).toEqual(["2026-01-07", "2026-01-28"]);
    const custom = await chart(`assetId=${a}&horizon=custom&from=2026-01-10&to=2026-01-20`);
    expect([custom.points[0].date, custom.points.at(-1).date]).toEqual([
      "2026-01-10",
      "2026-01-20",
    ]);
    expect(custom.trades).toEqual([]);
  });

  it("the map: weight, return and contribution of what is held, largest first", async () => {
    const map = async (q: string, as = anna) =>
      (await as({ method: "GET", url: `/api/positions/map?${q}` })).json();
    const total = await map("horizon=max");
    expect(total.end).toBe("2026-02-06");
    expect(total.cells).toEqual([
      {
        assetId: b,
        name: "B",
        ticker: null,
        value: "1020",
        weight: "0.519084",
        return: "0.017964",
        contribution: "18",
      },
      {
        assetId: a,
        name: "A",
        ticker: null,
        value: "945",
        weight: "0.480916",
        return: "0.042507",
        contribution: "84.5",
      },
    ]);
    // One portfolio: its securities alone, weights on its own value.
    const uno = await map(`portfolioId=${one}&horizon=1m`);
    expect(uno.start).toBe("2026-01-06");
    expect(uno.cells).toHaveLength(1);
    expect(uno.cells[0]).toMatchObject({ assetId: a, weight: "1" });
    // The week: from the close of 2026-01-30 (A 104, B 49).
    const week = await map("horizon=1w");
    expect(week.cells.map((c: { return: string }) => c.return)).toEqual(["0.040816", "0.009615"]);
    expect((await map("horizon=max", bruno)).cells).toEqual([]);
    expect(
      (await bruno({ method: "GET", url: `/api/positions/map?portfolioId=${one}&horizon=max` }))
        .statusCode,
    ).toBe(404);
  });

  it("nothing where the security is not held, for another user, or with a bad request", async () => {
    expect(await chart(`assetId=${a}&portfolioId=${two}&horizon=max`)).toBeNull();
    expect(await chart(`assetId=${a}&horizon=max`, bruno)).toBeNull();
    const bad = async (q: string, as = anna) =>
      (await as({ method: "GET", url: `/api/positions/chart?${q}` })).statusCode;
    expect(await bad(`assetId=${a}&portfolioId=${one}&horizon=max`, bruno)).toBe(404);
    expect(await bad(`assetId=${a}&horizon=custom&from=2026-01-20&to=2026-01-10`)).toBe(400);
    expect(await bad("horizon=max")).toBe(400);
  });
});
