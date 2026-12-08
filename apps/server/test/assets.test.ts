import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { fixtureHttp, type HttpClient } from "../src/prices/http.ts";
import { createPrices } from "../src/prices/index.ts";
import { FIXTURES, PASSWORD, setup, type TestContext, userAgent } from "./helpers.ts";
import { RECORDED_AT } from "./price-scenarios.ts";

describe("assets", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
  });
  afterEach(() => ctx.close());

  const search = (as: typeof anna, q: string) =>
    as({ method: "GET", url: `/api/assets/search?q=${encodeURIComponent(q)}` });

  it("searches by ISIN and creates a shared asset from the result, with its prices", async () => {
    const [candidate] = (await search(anna, "IE00B4L5Y983")).json();
    expect(candidate).toMatchObject({
      priceKey: "SWDA.ETF",
      taxClass: "standard",
      existingAssetId: null,
    });
    const created = await anna({
      method: "POST",
      url: "/api/assets",
      payload: { ...candidate, type: candidate.type, currency: candidate.currency },
    });
    expect(created.statusCode).toBe(201);
    const asset = created.json();
    expect(asset).toMatchObject({
      type: "etf",
      isins: ["IE00B4L5Y983"],
      provider: "borsa_italiana",
      shared: true,
      latestPrice: { price: "127.17", asOf: "2026-11-27T16:36:00.000Z" },
    });
    await ctx.prices.service.stop(); // waits for the history download
    const n = await ctx.db
      .selectFrom("daily_prices")
      .select((eb) => eb.fn.countAll().as("n"))
      .executeTakeFirstOrThrow();
    expect(Number(n.n)).toBeGreaterThan(2400);

    // The same listing again (even by another user) returns the existing shared asset.
    const [again] = (await search(bruno, "IE00B4L5Y983")).json();
    expect(again.existingAssetId).toBe(asset.id);
    const dup = await bruno({ method: "POST", url: "/api/assets", payload: again });
    expect(dup.statusCode).toBe(200);
    expect(dup.json().id).toBe(asset.id);
  });

  it("proposes the government tax class for a BTP and requires the bond fields", async () => {
    const [btp] = (await search(anna, "IT0005547408")).json();
    expect(btp).toMatchObject({ type: "bond", taxClass: "government" });
    // A BTP Valore pays twice or four times a year, by issue: the frequency is asked.
    expect(btp).toMatchObject({ couponRate: "3.25", couponFrequency: null });
    const missing = await anna({ method: "POST", url: "/api/assets", payload: btp });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toEqual({
      error: "bond_field_required",
      details: { field: "couponFrequency" },
    });
    const noMaturity = await anna({
      method: "POST",
      url: "/api/assets",
      payload: { ...btp, maturityDate: null },
    });
    expect(noMaturity.json()).toMatchObject({ details: { field: "maturityDate" } });
    const ok = await anna({
      method: "POST",
      url: "/api/assets",
      payload: { ...btp, maturityDate: "2027-06-28", couponRate: "3.25", couponFrequency: 4 },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({
      maturityDate: "2027-06-28",
      couponRate: "3.25",
      couponFrequency: 4,
    });
  });

  it("prefills coupon and maturity of a BTP from its description", async () => {
    const [btp] = (await search(anna, "IT0005594483")).json();
    expect(btp).toMatchObject({
      name: "BTPS 3.35 05/14/30",
      taxClass: "government",
      couponRate: "3.35",
      maturityDate: "2030-05-14",
      couponFrequency: null,
    });
  });

  it("adds the placement ISIN of a BTP Valore to the shared asset of its trading ISIN", async () => {
    const [trading] = (await search(anna, "IT0005594483")).json();
    const created = await anna({
      method: "POST",
      url: "/api/assets",
      payload: { ...trading, couponFrequency: 2 },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().isins).toEqual(["IT0005594483"]);

    const [placement] = (await search(bruno, "IT0005594491")).json();
    expect(placement).toMatchObject({
      isins: ["IT0005594483", "IT0005594491"],
      existingAssetId: created.json().id,
    });
    const asset = await bruno({ method: "GET", url: `/api/assets/${created.json().id}` });
    expect(asset.json().isins).toEqual(["IT0005594483", "IT0005594491"]);
  });

  it("creates a BTP Valore found by its placement ISIN with both ISINs", async () => {
    const [placement] = (await search(anna, "IT0005672016")).json();
    expect(placement).toMatchObject({ taxClass: "government", existingAssetId: null });
    const created = await anna({
      method: "POST",
      url: "/api/assets",
      // The client sends only the ISIN it searched: the server finds the other one itself.
      payload: { ...placement, isins: ["IT0005672016"], couponFrequency: 2 },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      isins: ["IT0005672016", "IT0005672024"],
      priceKey: "IT0005672024.MOT",
      shared: true,
    });
  });

  it("resolves the placement ISIN of an imported file to the trading listing", async () => {
    const res = await anna({
      method: "POST",
      url: "/api/assets/resolve-many",
      payload: { isins: ["IT0005672016"] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject([
      {
        isin: "IT0005672016",
        candidate: { isins: ["IT0005672024", "IT0005672016"], priceKey: "IT0005672024.MOT" },
      },
    ]);
  });

  it("resolves many ISINs with one request to OpenFIGI per ten", async () => {
    // The recorded answers are for one ISIN each: take a batch apart.
    const single = fixtureHttp(FIXTURES);
    const batches: number[] = [];
    const http: HttpClient = async (request) => {
      if (!request.url.includes("openfigi")) return single(request);
      const jobs = JSON.parse(request.body ?? "[]") as object[];
      batches.push(jobs.length);
      const out = [];
      for (const job of jobs) {
        const r = await single({ ...request, body: JSON.stringify([job]) });
        out.push((JSON.parse(r.body) as unknown[])[0]);
      }
      return { status: 200, body: JSON.stringify(out) };
    };
    const prices = createPrices(ctx.db, http, { now: () => RECORDED_AT });
    const app = await buildApp({ db: ctx.db, version: "test", prices });
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "anna", password: PASSWORD, client: "ios" },
    });
    const as = { authorization: `Bearer ${login.json().token}` };
    const res = await app.inject({
      method: "POST",
      url: "/api/assets/resolve-many",
      headers: as,
      payload: { isins: ["IE00B4L5Y983", "IE00B579F325"] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject([
      { isin: "IE00B4L5Y983", candidate: { priceKey: "SWDA.ETF" } },
      { isin: "IE00B579F325", candidate: { priceKey: "SGLD.ETF" } },
    ]);
    expect(batches).toEqual([2]);
    // Created from what was just resolved, without asking again.
    const created = await app.inject({
      method: "POST",
      url: "/api/assets",
      headers: as,
      payload: res.json()[1].candidate,
    });
    expect(created.statusCode).toBe(201);
    expect(batches).toEqual([2]);
    await prices.service.stop();
    await app.close();
  });

  it("refuses a binding whose provider has no price", async () => {
    const res = await anna({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "bond",
        name: "Matured",
        currency: "EUR",
        taxClass: "government",
        maturityDate: "2026-06-09",
        couponRate: "0",
        couponFrequency: 1,
        provider: "borsa_italiana",
        priceKey: "IT0005655037.MOT",
      },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("price_source_unavailable");
  });

  it("resolves a name-search result by ISIN", async () => {
    const results = (await search(anna, "vanguard all-world")).json();
    expect(results[0].provider).toBeNull();
    const res = await anna({
      method: "POST",
      url: "/api/assets/resolve",
      payload: { isin: "IE00B4L5Y983" },
    });
    expect(res.json().priceKey).toBe("SWDA.ETF");
  });

  it("manual assets belong to their creator; type and tax class are editable", async () => {
    const res = await anna({
      method: "POST",
      url: "/api/assets",
      payload: { type: "stock", name: "Titolo non quotato", currency: "EUR", taxClass: "standard" },
    });
    expect(res.statusCode).toBe(201);
    const asset = res.json();
    expect(asset).toMatchObject({ provider: "manual", shared: false, latestPrice: null });
    expect((await bruno({ method: "GET", url: `/api/assets/${asset.id}` })).statusCode).toBe(404);
    expect((await bruno({ method: "GET", url: "/api/assets" })).json()).toEqual([]);
    const patched = await anna({
      method: "PATCH",
      url: `/api/assets/${asset.id}`,
      payload: {
        type: "etc_etn",
        name: "Titolo",
        isins: ["IE00B579F325"],
        ticker: null,
        taxClass: "standard",
      },
    });
    expect(patched.json()).toMatchObject({ type: "etc_etn", isins: ["IE00B579F325"] });
    const other = await bruno({
      method: "PATCH",
      url: `/api/assets/${asset.id}`,
      payload: { type: "stock", name: "x", isins: [], ticker: null, taxClass: "standard" },
    });
    expect(other.statusCode).toBe(404);
  });
});
