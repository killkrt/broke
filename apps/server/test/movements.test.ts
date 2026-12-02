import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("movements", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let lungo: number;
  let breve: number;

  const asset = async (values: { type: "etf" | "bond"; owner?: number }) => {
    const row = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: values.owner ?? null,
        type: values.type,
        name: values.type === "bond" ? "BTP 3% 2030" : "ETF",
        quote_currency: "EUR",
        tax_class: values.type === "bond" ? "government" : "standard",
        maturity_date: values.type === "bond" ? "2030-03-01" : null,
        coupon_rate: values.type === "bond" ? "3" : null,
        coupon_frequency: values.type === "bond" ? 2 : null,
        price_provider: "manual",
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return row.id;
  };

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    const mk = async (name: string) =>
      (await anna({ method: "POST", url: "/api/portfolios", payload: { name } })).json()
        .id as number;
    lungo = await mk("Lungo");
    breve = await mk("Breve");
  });
  afterEach(() => ctx.close());

  const body = (over: Record<string, unknown>) => ({
    portfolioId: lungo,
    type: "buy",
    date: "2025-01-10",
    quantity: "10",
    price: "100",
    fees: "5",
    currency: "EUR",
    fxRate: "1",
    ...over,
  });
  const post = (as: typeof anna, payload: object) =>
    as({ method: "POST", url: "/api/movements", payload });

  it("records Example A and lists it newest first", async () => {
    const etf = await asset({ type: "etf" });
    expect((await post(anna, body({ assetId: etf }))).statusCode).toBe(201);
    expect(
      (await post(anna, body({ assetId: etf, date: "2025-03-05", quantity: "5", price: "110" })))
        .statusCode,
    ).toBe(201);
    const sell = await post(
      anna,
      body({
        assetId: etf,
        type: "sell",
        date: "2025-06-02",
        quantity: "6",
        price: "120",
        broker: "Directa",
      }),
    );
    expect(sell.statusCode).toBe(201);
    expect(sell.json()).toMatchObject({
      type: "sell",
      portfolioName: "Lungo",
      assetName: "ETF",
      broker: "Directa",
    });
    const list = (await anna({ method: "GET", url: "/api/movements" })).json();
    expect(list.map((m: { date: string }) => m.date)).toEqual([
      "2025-06-02",
      "2025-03-05",
      "2025-01-10",
    ]);
    expect((await anna({ method: "GET", url: "/api/movements/brokers" })).json()).toEqual([
      "Directa",
    ]);
  });

  it("refuses a sell larger than the quantity held on its date, saying when and how much", async () => {
    const etf = await asset({ type: "etf" });
    await post(anna, body({ assetId: etf, date: "2025-05-01" }));
    const early = await post(
      anna,
      body({ assetId: etf, type: "sell", date: "2025-04-01", quantity: "1" }),
    );
    expect(early.statusCode).toBe(409);
    expect(early.json()).toEqual({
      error: "negative_quantity",
      details: { date: "2025-04-01", held: "0" },
    });
    const big = await post(
      anna,
      body({ assetId: etf, type: "sell", date: "2025-06-01", quantity: "11" }),
    );
    expect(big.json().details).toEqual({ date: "2025-06-01", held: "10" });
    expect((await anna({ method: "GET", url: "/api/movements" })).json()).toHaveLength(1);
  });

  it("refuses edits and deletes that would make a quantity negative at any date", async () => {
    const etf = await asset({ type: "etf" });
    const buy = (await post(anna, body({ assetId: etf }))).json();
    await post(anna, body({ assetId: etf, type: "sell", date: "2025-02-01", quantity: "4" }));
    const later = await anna({
      method: "PUT",
      url: `/api/movements/${buy.id}`,
      payload: body({ assetId: etf, date: "2025-03-01" }),
    });
    expect(later.statusCode).toBe(409);
    expect(later.json().details.date).toBe("2025-02-01");
    // Moving the buy to another portfolio leaves the sell uncovered.
    const moved = await anna({
      method: "PUT",
      url: `/api/movements/${buy.id}`,
      payload: body({ assetId: etf, portfolioId: breve }),
    });
    expect(moved.statusCode).toBe(409);
    expect((await anna({ method: "DELETE", url: `/api/movements/${buy.id}` })).statusCode).toBe(
      409,
    );
    // Nothing changed.
    expect((await anna({ method: "GET", url: `/api/movements/${buy.id}` })).json()).toMatchObject({
      date: "2025-01-10",
      portfolioId: lungo,
    });
    // A valid edit goes through.
    const ok = await anna({
      method: "PUT",
      url: `/api/movements/${buy.id}`,
      payload: body({ assetId: etf, quantity: "12", fees: "0" }),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ quantity: "12", fees: "0" });
  });

  it("records a bond buy with accrued interest; accrued is refused on other assets", async () => {
    const btp = await asset({ type: "bond" });
    const etf = await asset({ type: "etf" });
    const res = await post(
      anna,
      body({ assetId: btp, quantity: "10000", price: "98.5", accruedInterest: "58.01" }),
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ assetType: "bond", accruedInterest: "58.01" });
    const bad = await post(anna, body({ assetId: etf, accruedInterest: "1" }));
    expect(bad.json()).toEqual({ error: "accrued_only_for_bonds" });
  });

  it("validates amounts, the EUR rate and the date", async () => {
    const etf = await asset({ type: "etf" });
    for (const q of ["0", "-1", "1e3", "1,5", ""]) {
      expect((await post(anna, body({ assetId: etf, quantity: q }))).statusCode, q).toBe(400);
    }
    expect((await post(anna, body({ assetId: etf, quantity: 1 }))).statusCode).toBe(400);
    expect((await post(anna, body({ assetId: etf, fxRate: "1.1" }))).json().error).toBe(
      "eur_rate_must_be_one",
    );
    expect((await post(anna, body({ assetId: etf, date: "2999-01-01" }))).json().error).toBe(
      "date_in_future",
    );
    const usd = await post(anna, body({ assetId: etf, currency: "USD", fxRate: "1.0512" }));
    expect(usd.statusCode).toBe(201);
  });

  it("user B never sees, changes or uses user A's movements, portfolios and manual assets", async () => {
    const shared = await asset({ type: "etf" });
    const mine = await asset({ type: "etf", owner: 1 });
    const m = (await post(anna, body({ assetId: shared }))).json();
    expect((await bruno({ method: "GET", url: "/api/movements" })).json()).toEqual([]);
    expect((await bruno({ method: "GET", url: `/api/movements/${m.id}` })).statusCode).toBe(404);
    expect(
      (
        await bruno({
          method: "PUT",
          url: `/api/movements/${m.id}`,
          payload: body({ assetId: shared }),
        })
      ).statusCode,
    ).toBe(404);
    expect((await bruno({ method: "DELETE", url: `/api/movements/${m.id}` })).statusCode).toBe(404);
    // Into A's portfolio: refused. With A's manual asset: refused.
    expect((await post(bruno, body({ assetId: shared }))).json().error).toBe("portfolio_not_found");
    const own = (
      await bruno({ method: "POST", url: "/api/portfolios", payload: { name: "B" } })
    ).json().id;
    expect((await post(bruno, body({ portfolioId: own, assetId: mine }))).json().error).toBe(
      "asset_not_found",
    );
    expect((await post(bruno, body({ portfolioId: own, assetId: shared }))).statusCode).toBe(201);
    expect((await anna({ method: "GET", url: "/api/movements" })).json()).toHaveLength(1);
    expect((await bruno({ method: "GET", url: "/api/movements/brokers" })).json()).toEqual([]);
  });

  it("FX rate lookup takes the ECB rate on or before the date", async () => {
    await ctx.db
      .insertInto("fx_rates")
      .values([
        { currency: "USD", date: "2026-11-26", rate: "1.0512" },
        { currency: "USD", date: "2026-11-27", rate: "1.0498" },
      ])
      .execute();
    const res = await anna({ method: "GET", url: "/api/fx/USD?date=2026-11-29" });
    expect(res.json()).toEqual({ currency: "USD", date: "2026-11-27", rate: "1.0498" });
    expect((await anna({ method: "GET", url: "/api/fx/EUR?date=2026-11-29" })).json().rate).toBe(
      "1",
    );
    expect((await anna({ method: "GET", url: "/api/fx/GBP?date=2026-11-29" })).statusCode).toBe(
      404,
    );
  });
});

describe("error bodies", () => {
  it("validation errors name the field", async () => {
    const ctx = await setup();
    const anna = await userAgent(ctx, "anna");
    const res = await anna({ method: "POST", url: "/api/portfolios", payload: { name: "" } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "validation", details: { field: "name" } });
    await ctx.close();
  });
});
