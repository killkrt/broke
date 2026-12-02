import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("movement types (M2)", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let pf: number;

  const asset = async (type: "stock" | "etf" | "bond", currency = "EUR") => {
    const bond = type === "bond";
    const row = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type,
        name: bond ? "BTP 3% 2030" : "Titolo",
        quote_currency: currency,
        tax_class: bond ? "government" : "standard",
        maturity_date: bond ? "2030-03-01" : null,
        coupon_rate: bond ? "3" : null,
        coupon_frequency: bond ? 2 : null,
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
    pf = (await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Lungo" } })).json()
      .id;
  });
  afterEach(() => ctx.close());

  const post = (payload: object, as = anna) =>
    as({ method: "POST", url: "/api/movements", payload: { portfolioId: pf, ...payload } });
  const buy = (assetId: number, over: object = {}) =>
    post({
      type: "buy",
      assetId,
      date: "2025-02-03",
      quantity: "20",
      price: "50",
      fees: "2",
      currency: "EUR",
      fxRate: "1",
      ...over,
    });

  it("records Example C (bond with coupons) and shows income and taxes in the overview", async () => {
    const btp = await asset("bond");
    expect(
      (
        await buy(btp, {
          date: "2025-11-10",
          quantity: "10000",
          price: "98.5",
          fees: "5",
          accruedInterest: "58.01",
        })
      ).statusCode,
    ).toBe(201);
    for (const date of ["2026-03-01", "2026-09-01"]) {
      const r = await post({
        type: "coupon",
        assetId: btp,
        date,
        grossAmount: "150",
        taxWithheld: "18.75",
        currency: "EUR",
        fxRate: "1",
      });
      expect(r.statusCode).toBe(201);
      expect(r.json()).toMatchObject({ type: "coupon", cashEur: "131.25", grossAmount: "150" });
    }
    const o = (await anna({ method: "GET", url: `/api/overview?portfolioId=${pf}` })).json();
    expect(o).toMatchObject({
      investedCapital: "9855",
      incomeReceived: "204.49",
      taxesPaid: "37.5",
    });
  });

  it("records Example G: USD dividend, split before a same-day sell, capital gains tax", async () => {
    const us = await asset("stock", "USD");
    const usd = { currency: "USD" };
    const first = await buy(us, { ...usd, fxRate: "1.04" });
    expect(first.statusCode).toBe(201);
    const div = {
      type: "dividend",
      assetId: us,
      date: "2025-05-15",
      grossAmount: "10",
      taxWithheld: "2.6",
      ...usd,
      fxRate: "1.12",
    };
    expect((await post(div)).statusCode).toBe(201);
    // Selling 30 needs the split of the same date, which is applied first (processing order).
    const sell = {
      type: "sell",
      assetId: us,
      date: "2025-06-10",
      quantity: "30",
      price: "30",
      fees: "2",
      ...usd,
      fxRate: "1.14",
    };
    expect((await post(sell)).json()).toMatchObject({ error: "negative_quantity" });
    const split = { type: "split", assetId: us, date: "2025-06-10", splitNew: "2", splitOld: "1" };
    const s = await post(split);
    expect(s.statusCode).toBe(201);
    expect(s.json()).toMatchObject({ currency: "USD", fxRate: "1", cashEur: null });
    expect((await post({ ...sell, quantity: "10" })).statusCode).toBe(201);
    const tax = await post({
      type: "tax",
      date: "2025-06-10",
      taxKind: "capital_gain",
      amount: "5.27",
    });
    expect(tax.statusCode).toBe(201);
    expect(tax.json()).toMatchObject({ assetId: null, assetName: null, cashEur: "-5.27" });

    const o = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(o.positions[0].quantity).toBe("30");
    expect(o.taxesPaid.slice(0, 12)).toBe("7.5914285714");

    // Deleting the buy would leave the split with nothing held.
    const id = first.json().id;
    expect((await anna({ method: "DELETE", url: `/api/movements/${id}` })).statusCode).toBe(409);

    const list = (await anna({ method: "GET", url: "/api/movements?type=dividend" })).json();
    expect(list).toHaveLength(1);
    expect(list[0].cashEur.slice(0, 6)).toBe("6.6071");
  });

  it("refuses a split when nothing is held, and type/asset mismatches", async () => {
    const etf = await asset("etf");
    const btp = await asset("bond");
    const split = {
      type: "split",
      assetId: etf,
      date: "2025-01-01",
      splitNew: "1",
      splitOld: "10",
    };
    const r = await post(split);
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: "nothing_held", details: { date: "2025-01-01", held: "0" } });
    const income = {
      date: "2025-03-01",
      grossAmount: "10",
      taxWithheld: "1",
      currency: "EUR",
      fxRate: "1",
    };
    expect((await post({ type: "coupon", assetId: etf, ...income })).json().error).toBe(
      "coupon_only_for_bonds",
    );
    expect((await post({ type: "dividend", assetId: btp, ...income })).json().error).toBe(
      "dividend_not_for_bonds",
    );
    expect(
      (await post({ type: "dividend", assetId: etf, ...income, taxWithheld: "11" })).json().error,
    ).toBe("withheld_exceeds_gross");
    expect((await post({ ...split, assetId: btp })).json().error).toBe("split_not_for_bonds");
    expect((await post({ ...split, splitNew: "2", splitOld: "2" })).json().error).toBe(
      "split_ratio_one",
    );
    expect(
      (await post({ type: "tax", date: "2025-01-01", taxKind: "other", amount: "0" })).statusCode,
    ).toBe(400);
  });

  it("allows a dividend after the position was sold, and a negative tax (credit)", async () => {
    const etf = await asset("etf");
    await buy(etf);
    await post({
      type: "sell",
      assetId: etf,
      date: "2025-03-01",
      quantity: "20",
      price: "55",
      fees: "0",
      currency: "EUR",
      fxRate: "1",
    });
    const d = await post({
      type: "dividend",
      assetId: etf,
      date: "2025-04-01",
      grossAmount: "5",
      taxWithheld: "1.3",
      currency: "EUR",
      fxRate: "1",
    });
    expect(d.statusCode).toBe(201);
    const credit = await post({
      type: "tax",
      date: "2025-04-02",
      taxKind: "capital_gain",
      amount: "-10",
    });
    expect(credit.json().cashEur).toBe("10");
    const o = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(o).toMatchObject({ incomeReceived: "3.7", taxesPaid: "-8.7", positions: [] });
  });

  it("reports the holding before a date for the form, scoped to the owner", async () => {
    const btp = await asset("bond");
    await buy(btp, { date: "2025-11-10", quantity: "10000", price: "98.5", fees: "5" });
    const q = (date: string, as = anna) =>
      as({
        method: "GET",
        url: `/api/movements/holding?portfolioId=${pf}&assetId=${btp}&date=${date}`,
      });
    expect((await q("2025-11-10")).json().quantity).toBe("0");
    expect((await q("2025-11-11")).json()).toEqual({
      quantity: "10000",
      totalCost: "9855",
      averagePrice: "98.55",
    });
    expect((await q("2025-11-11", bruno)).statusCode).toBe(404);
  });

  it("edits a movement into another type", async () => {
    const etf = await asset("etf");
    await buy(etf);
    const d = await post({
      type: "dividend",
      assetId: etf,
      date: "2025-04-01",
      grossAmount: "5",
      taxWithheld: "0",
      currency: "EUR",
      fxRate: "1",
    });
    const id = d.json().id;
    const r = await anna({
      method: "PUT",
      url: `/api/movements/${id}`,
      payload: {
        portfolioId: pf,
        type: "tax",
        date: "2025-04-01",
        taxKind: "stamp_duty",
        amount: "34.2",
      },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      type: "tax",
      assetId: null,
      grossAmount: null,
      amount: "34.2",
    });
  });
});
