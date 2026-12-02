import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, setup, type TestContext, userAgent } from "./helpers.ts";

/** Regression tests for the M1 code review findings. */
describe("shared assets", () => {
  let ctx: TestContext;
  let admin: Awaited<ReturnType<typeof userAgent>>;
  let bob: Awaited<ReturnType<typeof userAgent>>;

  beforeEach(async () => {
    ctx = await setup();
    admin = await userAgent(ctx, "anna", true);
    bob = await userAgent(ctx, "bob");
  });
  afterEach(() => ctx.close());

  const swda = async () => {
    const [c] = (await admin({ method: "GET", url: "/api/assets/search?q=IE00B4L5Y983" })).json();
    return (await admin({ method: "POST", url: "/api/assets", payload: c })).json();
  };

  it("a non-administrator cannot change a shared asset; an administrator can", async () => {
    const asset = await swda();
    const patch = {
      type: "bond",
      name: "pwned",
      isins: [],
      ticker: null,
      taxClass: "standard",
      maturityDate: "2030-01-01",
      couponRate: "1",
      couponFrequency: 1,
    };
    const res = await bob({ method: "PATCH", url: `/api/assets/${asset.id}`, payload: patch });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "shared_asset_read_only" });
    expect((await admin({ method: "GET", url: `/api/assets/${asset.id}` })).json().name).not.toBe(
      "pwned",
    );
    const ok = await admin({
      method: "PATCH",
      url: `/api/assets/${asset.id}`,
      payload: { ...patch, type: "etf", name: "MSCI World", isins: ["IE00B4L5Y983"] },
    });
    expect(ok.json()).toMatchObject({ name: "MSCI World", type: "etf" });
  });

  it("the identity of a shared asset comes from the provider, not from the client", async () => {
    const res = await bob({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "stock",
        name: "Bogus",
        isins: ["IE00B4L5Y983"],
        currency: "USD",
        taxClass: "standard",
        provider: "borsa_italiana",
        priceKey: "SWDA.ETF",
        ticker: "X",
        exchange: "Nowhere",
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      currency: "EUR",
      ticker: "SWDA",
      exchange: "ETFplus",
      isins: ["IE00B4L5Y983"],
    });
    // A binding that does not belong to the ISIN sent is refused.
    const mismatch = await bob({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "bond",
        name: "x",
        isins: ["IE00B4L5Y983"],
        currency: "EUR",
        taxClass: "government",
        maturityDate: "2030-01-01",
        couponRate: "1",
        couponFrequency: 1,
        provider: "borsa_italiana",
        priceKey: "IT0005547408.MOT",
      },
    });
    expect(mismatch.statusCode).toBe(422);
  });

  it("an asset with accrued interest on its movements cannot stop being a bond", async () => {
    const res = await admin({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "bond",
        name: "Bond a mano",
        currency: "EUR",
        taxClass: "standard",
        maturityDate: "2030-01-01",
        couponRate: "2",
        couponFrequency: 2,
      },
    });
    const bond = res.json();
    const p = (
      await admin({ method: "POST", url: "/api/portfolios", payload: { name: "P" } })
    ).json();
    await admin({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: p.id,
        assetId: bond.id,
        type: "buy",
        date: "2025-01-10",
        quantity: "1000",
        price: "100",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
        accruedInterest: "3",
      },
    });
    const change = await admin({
      method: "PATCH",
      url: `/api/assets/${bond.id}`,
      payload: { type: "etf", name: "x", isins: [], ticker: null, taxClass: "standard" },
    });
    expect(change.statusCode).toBe(409);
    expect(change.json().error).toBe("asset_has_accrued_interest");
  });
});

describe("login throttle", () => {
  it("parallel wrong logins cannot get past the limit", async () => {
    const ctx = await setup();
    await userAgent(ctx, "anna");
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        ctx.app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { username: "anna", password: "wrong" },
        }),
      ),
    );
    const codes = results.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(5);
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(7);
    await ctx.close();
  });
});

describe("login throttle per address", () => {
  it("one user's wrong passwords do not lock out another user on the same network", async () => {
    const ctx = await setup();
    await userAgent(ctx, "anna");
    await userAgent(ctx, "bruno");
    const login = (username: string, password: string) =>
      ctx.app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password } });
    for (let i = 0; i < 6; i++) await login("bruno", "wrong");
    expect((await login("bruno", PASSWORD)).statusCode).toBe(429);
    expect((await login("anna", PASSWORD)).statusCode).toBe(200);
    await ctx.close();
  });
});
