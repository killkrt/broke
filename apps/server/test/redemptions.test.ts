import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { syncAllRedemptions } from "../src/redemptions.ts";
import { setup, type TestContext, userAgent } from "./helpers.ts";

describe("redemption at maturity", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let pf: number;
  let bot: number;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    pf = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Reddito" } })
    ).json().id;
    bot = (
      await ctx.db
        .insertInto("assets")
        .values({
          owner_id: null,
          type: "bond",
          name: "BOT 2026",
          quote_currency: "EUR",
          tax_class: "government",
          maturity_date: "2026-03-13",
          coupon_rate: "0",
          coupon_frequency: 1,
          price_provider: "manual",
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  });
  afterEach(() => ctx.close());

  const trade = (type: "buy" | "sell", date: string, quantity: string) =>
    anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: pf,
        type,
        assetId: bot,
        date,
        quantity,
        price: "98",
        fees: "1",
        currency: "EUR",
        fxRate: "1",
      },
    });
  const redemptions = async () =>
    (await anna({ method: "GET", url: "/api/movements?type=redemption" })).json();

  it("is created for the nominal held, follows it, and is removed when nothing is held", async () => {
    const b = await trade("buy", "2025-09-10", "10000");
    expect(b.statusCode).toBe(201);
    // Created as soon as a movement touches a matured bond.
    expect(await redemptions()).toMatchObject([
      {
        date: "2026-03-13",
        quantity: "10000",
        price: "100",
        fees: "0",
        generated: true,
        cashEur: "10000",
      },
    ]);
    await trade("buy", "2025-10-01", "5000");
    expect((await redemptions())[0].quantity).toBe("15000");
    await trade("sell", "2026-01-15", "15000");
    expect(await redemptions()).toEqual([]);

    const o = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(o.positions).toEqual([]);
  });

  it("closes the position with the realised gain at 100", async () => {
    await trade("buy", "2025-09-10", "10000");
    const o = (await anna({ method: "GET", url: "/api/overview" })).json();
    expect(o).toMatchObject({ positions: [], realisedGain: "199", investedCapital: "0" });
    expect(o.closedPositions).toMatchObject([{ assetId: bot, realisedGain: "199", quantity: "0" }]);
  });

  it("once edited it is the user's; once deleted it is not created again", async () => {
    await trade("buy", "2025-09-10", "10000");
    const [r] = await redemptions();
    const edit = await anna({
      method: "PUT",
      url: `/api/movements/${r.id}`,
      payload: {
        portfolioId: pf,
        type: "redemption",
        assetId: bot,
        date: "2026-03-13",
        quantity: "10000",
        price: "100",
        fees: "2",
        currency: "EUR",
        fxRate: "1",
      },
    });
    expect(edit.json()).toMatchObject({ generated: false, fees: "2" });
    await trade("buy", "2025-10-01", "5000");
    expect((await redemptions()).map((x: { quantity: string }) => x.quantity)).toEqual(["10000"]);

    expect((await anna({ method: "DELETE", url: `/api/movements/${r.id}` })).statusCode).toBe(204);
    // Edited, then deleted: still dismissed, never generated again.
    await syncAllRedemptions(ctx.db);
    await trade("buy", "2025-10-02", "1000");
    expect(await redemptions()).toEqual([]);
  });

  it("follows a corrected maturity date and disappears when the asset is no longer a bond", async () => {
    await trade("buy", "2025-09-10", "10000");
    const put = (over: object) =>
      ctx.db.updateTable("assets").set(over).where("id", "=", bot).execute();
    await put({ maturity_date: "2026-01-20" });
    await syncAllRedemptions(ctx.db);
    expect((await redemptions())[0]).toMatchObject({ date: "2026-01-20", quantity: "10000" });
    await put({ maturity_date: "2099-06-20" });
    await syncAllRedemptions(ctx.db);
    expect(await redemptions()).toEqual([]);
  });

  it("resyncs when the asset is corrected through the API", async () => {
    const admin = await userAgent(ctx, "admin", true);
    await trade("buy", "2025-09-10", "10000");
    const asset = (await admin({ method: "GET", url: `/api/assets/${bot}` })).json();
    const r = await admin({
      method: "PATCH",
      url: `/api/assets/${bot}`,
      payload: {
        type: "etf",
        name: asset.name,
        isins: asset.isins,
        ticker: asset.ticker,
        taxClass: "standard",
        maturityDate: null,
        couponRate: null,
        couponFrequency: null,
      },
    });
    expect(r.statusCode).toBe(200);
    expect(await redemptions()).toEqual([]);
  });

  it("is not generated when the payout was already recorded as a sell after maturity", async () => {
    await trade("buy", "2025-09-10", "10000");
    const [g] = await redemptions();
    // Older data: the payout recorded by hand as a sell on the settlement date.
    await ctx.db.deleteFrom("movements").where("id", "=", g.id).execute();
    await ctx.db
      .insertInto("movements")
      .values({
        portfolio_id: pf,
        asset_id: bot,
        type: "sell",
        date: "2026-03-16",
        currency: "EUR",
        fx_rate: "1",
        quantity: "10000",
        price: "100",
        fees: "0",
        created_at: "now",
        updated_at: "now",
      })
      .execute();
    await syncAllRedemptions(ctx.db);
    expect(await redemptions()).toEqual([]);
    expect((await anna({ method: "GET", url: "/api/overview" })).statusCode).toBe(200);
    expect((await trade("buy", "2025-10-01", "1")).statusCode).toBe(201);
  });

  it("counts a partial early redemption entered by the user", async () => {
    await trade("buy", "2025-09-10", "10000");
    const early = await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: pf,
        type: "redemption",
        assetId: bot,
        date: "2025-12-01",
        quantity: "3000",
        price: "100",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
      },
    });
    expect(early.statusCode).toBe(201);
    const list = await redemptions();
    expect(
      list.map((x: { quantity: string; generated: boolean }) => [x.quantity, x.generated]),
    ).toEqual([
      ["7000", true],
      ["3000", false],
    ]);
  });

  it("the startup run creates redemptions for bonds that matured since the last run", async () => {
    await ctx.db
      .updateTable("assets")
      .set({ maturity_date: "2099-01-01" })
      .where("id", "=", bot)
      .execute();
    await trade("buy", "2025-09-10", "10000");
    expect(await redemptions()).toEqual([]);
    await syncAllRedemptions(ctx.db, "2099-01-01");
    expect((await redemptions())[0]).toMatchObject({ date: "2099-01-01", quantity: "10000" });
  });
});
