import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixtureHttp } from "../src/prices/http.ts";
import { priceService } from "../src/prices/service.ts";
import { FIXTURES, setup, type TestContext, userAgent } from "./helpers.ts";
import { clients, RECORDED_AT, scenarios } from "./price-scenarios.ts";

describe("indices (recorded fixtures)", () => {
  const c = clients(fixtureHttp(FIXTURES));

  it("takes the index's own series, not a broker's indication", async () => {
    expect(await scenarios.indexSp500(c)).toEqual({
      name: "S&P 500",
      exchange: "S&P INDICES",
      currency: "USD",
      priceKey: "INDEX/4359526@4359526",
    });
    expect((await scenarios.indexMsciWorld(c))?.currency).toBe("USD");
    expect((await scenarios.dailyIndex(c)).length).toBeGreaterThan(2400);
    expect((await scenarios.latestIndex(c))?.price).toBe("7346.35");
  });

  it("an index is never proposed as a security to hold", async () => {
    expect(await scenarios.searchIndexIsin(c)).toEqual([]);
  });
});

describe("benchmark", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;
  let etf: number;
  let portfolio: number;

  /** Anna's on the portfolio of the tests; Bruno's on his Total. */
  const url = (as: typeof anna) =>
    as === anna ? `/api/benchmark?portfolioId=${portfolio}` : "/api/benchmark";
  const put = (payload: object, as = anna) => as({ method: "PUT", url: url(as), payload });
  const perf = async (h: string) =>
    (
      await anna({ method: "GET", url: `/api/performance?portfolioId=${portfolio}&horizon=${h}` })
    ).json();

  beforeEach(async () => {
    ctx = await setup({ now: () => new Date("2026-11-29T20:00:00Z") });
    anna = await userAgent(ctx, "anna");
    bruno = await userAgent(ctx, "bruno");
    portfolio = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Uno" } })
    ).json().id;
    etf = (
      await ctx.db
        .insertInto("assets")
        .values({
          type: "etf",
          name: "ETF",
          quote_currency: "EUR",
          tax_class: "standard",
          price_provider: "borsa_italiana",
          price_key: "ETF.ETF",
          created_at: "now",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    await ctx.db
      .insertInto("daily_prices")
      .values([
        { asset_id: etf, date: "2026-01-05", close: "100" },
        { asset_id: etf, date: "2026-11-27", close: "110" },
      ])
      .execute();
    await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: portfolio,
        assetId: etf,
        type: "buy",
        date: "2026-01-05",
        quantity: "10",
        price: "100",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
      },
    });
  });
  afterEach(() => ctx.close());

  it("an index: its history is loaded, it is compared in euro, and it cannot be held", async () => {
    expect((await perf("ytd")).benchmark).toBeNull();
    const res = await put({ index: "4359526" });
    expect(res.statusCode).toBe(200);
    const id = res.json().assetId as number;
    expect(res.json()).toMatchObject({ name: "S&P 500", isIndex: true });
    const { performance, benchmark } = await perf("max");
    expect(benchmark).toMatchObject({ assetId: id, name: "S&P 500", since: "2026-01-04" });
    expect(benchmark.points).toHaveLength(performance.points.length);
    const close = async (date: string) =>
      (
        await ctx.db
          .selectFrom("daily_prices")
          .select("close")
          .where("asset_id", "=", id)
          .where("date", "<=", date)
          .orderBy("date", "desc")
          .limit(1)
          .executeTakeFirstOrThrow()
      ).close;
    const rate = async (date: string) =>
      (
        await ctx.db
          .selectFrom("fx_rates")
          .select("rate")
          .where("currency", "=", "USD")
          .where("date", "<=", date)
          .orderBy("date", "desc")
          .limit(1)
          .executeTakeFirstOrThrow()
      ).rate;
    const expected =
      Number(await close("2026-06-30")) /
        Number(await rate("2026-06-30")) /
        (Number(await close("2026-01-04")) / Number(await rate("2026-01-04"))) -
      1;
    const i = performance.points.findIndex((p: { date: string }) => p.date === "2026-06-30");
    expect(Number(benchmark.points[i])).toBeCloseTo(expected, 6);

    const list = (await anna({ method: "GET", url: "/api/assets" })).json();
    expect(list.map((a: { id: number }) => a.id)).toEqual([etf]);
    const held = await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: portfolio,
        assetId: id,
        type: "buy",
        date: "2026-01-05",
        quantity: "1",
        price: "1",
        fees: "0",
        currency: "USD",
        fxRate: "1",
      },
    });
    expect(held.statusCode).toBe(404);
    // Choosing it again does not create it twice; another user shares it, with their own choice.
    expect((await put({ index: "4359526" }, bruno)).json().assetId).toBe(id);
    expect((await bruno({ method: "DELETE", url: "/api/benchmark" })).statusCode).toBe(204);
    expect((await anna({ method: "GET", url: url(anna) })).json().benchmark.assetId).toBe(id);
  });

  it("a security already known, from its first price on", async () => {
    expect((await put({ assetId: etf })).statusCode).toBe(200);
    const { performance, benchmark } = await perf("max");
    // No price on 4 January: the line starts from 0 on the 5th.
    expect(benchmark.since).toBe("2026-01-05");
    expect(benchmark.points[0]).toBe("0");
    expect(benchmark.twr).toBe("0.1");
    expect(benchmark.points).toHaveLength(performance.points.length);
  });

  it("a security only compared with is not one to hold, until someone adds it", async () => {
    const isin = "IE00B4L5Y983";
    const id = (await put({ isin })).json().assetId as number;
    const listed = async () =>
      (await anna({ method: "GET", url: "/api/assets" })).json().map((a: { id: number }) => a.id);
    expect(await listed()).toEqual([etf]);
    expect((await anna({ method: "GET", url: `/api/assets/${id}` })).statusCode).toBe(404);
    const [candidate] = (
      await bruno({ method: "GET", url: `/api/assets/search?q=${isin}` })
    ).json();
    expect(candidate.existingAssetId).toBeNull();
    const created = await bruno({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "etc_etn",
        name: "Nome confermato",
        isins: [isin],
        ticker: "SWDA",
        currency: "EUR",
        taxClass: "standard",
        provider: candidate.provider,
        priceKey: candidate.priceKey,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ id, type: "etc_etn", name: "Nome confermato" });
    expect((await listed()).sort()).toEqual([etf, id].sort());
    // Still the benchmark of who chose it.
    expect((await anna({ method: "GET", url: url(anna) })).json().benchmark.name).toBe(
      "Nome confermato",
    );
  });

  it("chosen again after a while, its missing history is loaded at once", async () => {
    const from: string[] = [];
    const provider = {
      id: "borsa_italiana" as const,
      daily: async (_key: string, start: string) => {
        from.push(start);
        return [{ date: "2026-11-27", close: "112" }];
      },
      intraday: async () => [],
      latest: async () => null,
    };
    const service = priceService({
      db: ctx.db,
      providers: { borsa_italiana: provider, onvista: { ...provider, id: "onvista" } },
      ecb: { rates: async () => [], shortTermRate: async () => [] },
      now: () => RECORDED_AT,
    });
    await ctx.db.deleteFrom("daily_prices").where("date", "=", "2026-11-27").execute();
    await service.ensureHistoryOf(etf);
    await service.ensureHistoryOf(etf); // complete now: not asked again
    expect(from).toEqual(["2025-12-29"]);
    await service.stop();
  });

  it("over one day, nothing when it has no price of the session", async () => {
    await put({ assetId: etf });
    expect((await perf("1d")).benchmark).toBeNull();
  });

  it("each portfolio and the Total have their own", async () => {
    const other = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Due" } })
    ).json().id;
    const of = async (q: string) =>
      (await anna({ method: "GET", url: `/api/benchmark${q}` })).json().benchmark?.assetId ?? null;
    await put({ assetId: etf });
    expect(await of(`?portfolioId=${portfolio}`)).toBe(etf);
    expect(await of(`?portfolioId=${other}`)).toBeNull();
    expect(await of("")).toBeNull();
    const index = (
      await anna({ method: "PUT", url: "/api/benchmark", payload: { index: "4359526" } })
    ).json().assetId;
    expect(await of("")).toBe(index);
    expect(await of(`?portfolioId=${portfolio}`)).toBe(etf);
    const total = (await anna({ method: "GET", url: "/api/performance?horizon=max" })).json();
    expect(total.benchmark.assetId).toBe(index);
    expect((await perf("max")).benchmark.assetId).toBe(etf);
    await anna({ method: "DELETE", url: url(anna) });
    expect(await of(`?portfolioId=${portfolio}`)).toBeNull();
    expect(await of("")).toBe(index);
    // Another user's portfolio is not there.
    for (const method of ["GET", "DELETE"] as const) {
      expect((await bruno({ method, url: url(anna) })).statusCode).toBe(404);
    }
    const res = await bruno({ method: "PUT", url: url(anna), payload: { assetId: etf } });
    expect(res.statusCode).toBe(404);
  });

  it("search lists known securities, indices and ETFs", async () => {
    const res = await anna({ method: "GET", url: "/api/benchmark/search?q=FTSE%20MIB" });
    const list = res.json();
    expect(list[0]).toMatchObject({ kind: "index", name: "FTSE MIB", entityValue: "7385442" });
    expect(list.some((c: { kind: string }) => c.kind === "security")).toBe(true);
  });

  it("refuses what cannot be compared", async () => {
    expect((await put({ assetId: 9999 })).statusCode).toBe(404);
    expect((await put({ index: "abc" })).statusCode).toBe(400);
    // No fixture: the source cannot be reached.
    expect((await put({ index: "1" })).statusCode).toBe(502);
    const manual = await anna({
      method: "POST",
      url: "/api/assets",
      payload: {
        type: "bond",
        name: "BTP",
        currency: "EUR",
        taxClass: "government",
        maturityDate: "2030-03-01",
        couponRate: "3",
        couponFrequency: 2,
      },
    });
    expect((await put({ assetId: manual.json().id })).statusCode).toBe(422);
    expect((await put({ assetId: manual.json().id }, bruno)).statusCode).toBe(404);
  });
});
