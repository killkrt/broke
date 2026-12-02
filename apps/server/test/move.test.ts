import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("bulk move, bulk delete and filters", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let lungo: number;
  let breve: number;
  let etf: number;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    const mk = async (name: string) =>
      (await anna({ method: "POST", url: "/api/portfolios", payload: { name } })).json()
        .id as number;
    lungo = await mk("Lungo");
    breve = await mk("Breve");
    etf = (
      await ctx.db
        .insertInto("assets")
        .values({
          owner_id: null,
          type: "etf",
          name: "ETF",
          quote_currency: "EUR",
          tax_class: "standard",
          price_provider: "manual",
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  });
  afterEach(() => ctx.close());

  const trade = async (type: "buy" | "sell", date: string, quantity: string, broker: string) =>
    (
      await anna({
        method: "POST",
        url: "/api/movements",
        payload: {
          portfolioId: lungo,
          type,
          assetId: etf,
          date,
          quantity,
          price: "100",
          fees: "0",
          currency: "EUR",
          fxRate: "1",
          broker,
        },
      })
    ).json().id as number;
  const list = async (query = "") =>
    (await anna({ method: "GET", url: `/api/movements${query}` })).json() as {
      id: number;
      portfolioId: number;
    }[];

  it("moves several movements at once, refusing a move that leaves a sell uncovered", async () => {
    const b1 = await trade("buy", "2024-03-01", "10", "Directa");
    const b2 = await trade("buy", "2025-03-01", "5", "Fineco");
    const s1 = await trade("sell", "2025-06-01", "12", "Directa");

    // Moving only the first buy would leave the sell in Lungo with 5.
    const bad = await anna({
      method: "POST",
      url: "/api/movements/move",
      payload: { ids: [b1], portfolioId: breve },
    });
    expect(bad.statusCode).toBe(409);
    expect(bad.json().error).toBe("negative_quantity");
    expect((await list(`?portfolioId=${breve}`)).length).toBe(0);

    const ok = await anna({
      method: "POST",
      url: "/api/movements/move",
      payload: { ids: [b1, b2, s1], portfolioId: breve },
    });
    expect(ok.json()).toEqual({ moved: 3 });
    expect((await list(`?portfolioId=${breve}`)).map((m) => m.id).sort()).toEqual(
      [b1, b2, s1].sort(),
    );

    expect((await list("?broker=Directa")).map((m) => m.id).sort()).toEqual([b1, s1].sort());
    expect((await list("?year=2025")).length).toBe(2);
    expect((await list("?type=sell")).map((m) => m.id)).toEqual([s1]);
  });

  it("deletes several at once, all or none, and only the owner's", async () => {
    const b1 = await trade("buy", "2024-03-01", "10", "Directa");
    const s1 = await trade("sell", "2025-06-01", "4", "Directa");
    const del = (ids: number[], as = anna) =>
      as({ method: "POST", url: "/api/movements/delete", payload: { ids } });
    expect((await del([b1])).statusCode).toBe(409);
    expect((await del([b1, s1], bruno)).statusCode).toBe(404);
    expect(
      (
        await bruno({
          method: "POST",
          url: "/api/movements/move",
          payload: { ids: [b1], portfolioId: breve },
        })
      ).statusCode,
    ).toBe(404);
    expect((await del([b1, s1])).json()).toEqual({ deleted: 2 });
    expect(await list()).toEqual([]);
  });
});
