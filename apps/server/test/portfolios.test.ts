import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("portfolios", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
  });
  afterEach(() => ctx.close());

  const create = (as: typeof anna, name: string) =>
    as({ method: "POST", url: "/api/portfolios", payload: { name } });

  it("creates, lists, renames and deletes", async () => {
    const res = await create(anna, "  Lungo termine ");
    expect(res.statusCode).toBe(201);
    const p = res.json();
    expect(p).toMatchObject({ name: "Lungo termine", movementCount: 0 });
    expect((await anna({ method: "GET", url: "/api/portfolios" })).json()).toHaveLength(1);
    const renamed = await anna({
      method: "PATCH",
      url: `/api/portfolios/${p.id}`,
      payload: { name: "Pensione" },
    });
    expect(renamed.json().name).toBe("Pensione");
    expect((await anna({ method: "DELETE", url: `/api/portfolios/${p.id}` })).statusCode).toBe(204);
    expect((await anna({ method: "GET", url: "/api/portfolios" })).json()).toEqual([]);
  });

  it("refuses duplicate and empty names", async () => {
    await create(anna, "Lungo");
    const dup = await create(anna, "Lungo");
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "portfolio_name_taken", details: { name: "Lungo" } });
    expect((await create(anna, "   ")).statusCode).toBe(400);
    // Another user may use the same name.
    expect((await create(bruno, "Lungo")).statusCode).toBe(201);
  });

  it("refuses to delete a portfolio with movements, saying how many", async () => {
    const p = (await create(anna, "Lungo")).json();
    await ctx.db
      .insertInto("assets")
      .values({
        type: "etf",
        name: "ETF",
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "manual",
        created_at: "now",
      })
      .execute();
    await ctx.db
      .insertInto("movements")
      .values({
        portfolio_id: p.id,
        asset_id: 1,
        type: "buy",
        date: "2025-01-10",
        currency: "EUR",
        fx_rate: "1",
        quantity: "1",
        price: "1",
        fees: "0",
        created_at: "now",
        updated_at: "now",
      })
      .execute();
    const res = await anna({ method: "DELETE", url: `/api/portfolios/${p.id}` });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "portfolio_has_movements", details: { count: 1 } });
  });

  it("user B never sees or changes user A's portfolios", async () => {
    const p = (await create(anna, "Lungo")).json();
    expect((await bruno({ method: "GET", url: "/api/portfolios" })).json()).toEqual([]);
    const rename = await bruno({
      method: "PATCH",
      url: `/api/portfolios/${p.id}`,
      payload: { name: "Mio" },
    });
    expect(rename.statusCode).toBe(404);
    expect((await bruno({ method: "DELETE", url: `/api/portfolios/${p.id}` })).statusCode).toBe(
      404,
    );
    expect((await anna({ method: "GET", url: "/api/portfolios" })).json()[0].name).toBe("Lungo");
  });

  it("keeps the order the user chooses; a new portfolio goes last", async () => {
    const a = (await create(anna, "A")).json();
    const b = (await create(anna, "B")).json();
    const c = (await create(anna, "C")).json();
    const names = async () =>
      (await anna({ method: "GET", url: "/api/portfolios" }))
        .json()
        .map((p: { name: string }) => p.name);
    expect(await names()).toEqual(["A", "B", "C"]);
    const res = await anna({
      method: "PUT",
      url: "/api/portfolios/order",
      payload: { ids: [c.id, a.id, b.id] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((p: { name: string }) => p.name)).toEqual(["C", "A", "B"]);
    expect(await names()).toEqual(["C", "A", "B"]);
    await create(anna, "D");
    expect(await names()).toEqual(["C", "A", "B", "D"]);
    // The Total lists its portfolios in the same order.
    const overview = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(overview.portfolios.map((p: { name: string }) => p.name)).toEqual(["C", "A", "B", "D"]);
  });

  it("refuses an order that is not exactly the owner's portfolios", async () => {
    const a = (await create(anna, "A")).json();
    const b = (await create(anna, "B")).json();
    const other = (await create(bruno, "X")).json();
    const order = (ids: number[]) =>
      anna({ method: "PUT", url: "/api/portfolios/order", payload: { ids } });
    for (const ids of [[a.id], [a.id, a.id], [a.id, b.id, other.id], [a.id, other.id], []]) {
      const res = await order(ids);
      expect(res.statusCode, JSON.stringify(ids)).toBe(409);
      expect(res.json()).toEqual({ error: "portfolio_order_stale" });
    }
    expect(
      (await anna({ method: "GET", url: "/api/portfolios" }))
        .json()
        .map((p: { id: number }) => p.id),
    ).toEqual([a.id, b.id]);
    expect((await bruno({ method: "GET", url: "/api/portfolios" })).json()).toHaveLength(1);
  });

  it("requires a session", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/api/portfolios" })).statusCode).toBe(401);
  });
});
