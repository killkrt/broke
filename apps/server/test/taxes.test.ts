import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("tax register", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
  });
  afterEach(() => ctx.close());

  it("lists tax movements and withholdings in EUR, newest first, owner only", async () => {
    const pf = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Lungo" } })
    ).json().id;
    const asset = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type: "stock",
        name: "Acme",
        quote_currency: "USD",
        tax_class: "standard",
        price_provider: "manual",
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const post = (payload: object) =>
      anna({ method: "POST", url: "/api/movements", payload: { portfolioId: pf, ...payload } });
    await post({
      type: "buy",
      assetId: asset.id,
      date: "2025-02-03",
      quantity: "20",
      price: "50",
      fees: "2",
      currency: "USD",
      fxRate: "1.04",
    });
    const income = { assetId: asset.id, grossAmount: "10", currency: "USD", fxRate: "1.25" };
    await post({ type: "dividend", date: "2025-05-15", taxWithheld: "2.5", ...income });
    await post({ type: "dividend", date: "2025-05-16", taxWithheld: "0", ...income });
    await post({ type: "tax", date: "2026-01-10", taxKind: "stamp_duty", amount: "34.2" });

    const rows = (await anna({ method: "GET", url: "/api/taxes" })).json();
    expect(rows).toMatchObject([
      { date: "2026-01-10", kind: "stamp_duty", amount: "34.2", source: "tax", assetName: null },
      {
        date: "2025-05-15",
        kind: "withholding",
        amount: "2",
        source: "dividend",
        assetName: "Acme",
      },
    ]);
    expect((await bruno({ method: "GET", url: "/api/taxes" })).json()).toEqual([]);
  });
});
