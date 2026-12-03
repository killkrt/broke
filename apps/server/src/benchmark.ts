import {
  type BenchmarkInput,
  type BenchmarkSeries,
  benchmarkSeries,
  type DatedPrice,
  dec,
  round,
  toDecimalString,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import type { AssetType } from "./db/schema.ts";
import type { Prices } from "./prices/index.ts";
import type { OnvistaSearchResult } from "./prices/onvista.ts";
import { romeDate } from "./prices/time.ts";
import type { IntradayBar } from "./prices/types.ts";

/** The benchmark of a portfolio or of the Total: one index or security (domain.md). */

export interface Benchmark {
  readonly assetId: number;
  readonly name: string;
  readonly ticker: string | null;
  readonly isIndex: boolean;
}

/** Ready-made indices of the source; whether their level includes reinvested dividends. */
export const PRESETS = [
  { name: "MSCI World", entityValue: "10370091", dividends: true },
  { name: "MSCI ACWI", entityValue: "1342039", dividends: false },
  { name: "S&P 500", entityValue: "4359526", dividends: false },
  { name: "EURO STOXX 50", entityValue: "193737", dividends: true },
  { name: "FTSE MIB", entityValue: "43465537", dividends: true },
] as const;

/** Null `portfolioId`: the Total. */
export async function benchmarkOf(
  db: Db,
  ownerId: number,
  portfolioId: number | null,
): Promise<Benchmark | null> {
  const chosen =
    portfolioId === null
      ? await db
          .selectFrom("users")
          .select("benchmark_asset_id as id")
          .where("id", "=", ownerId)
          .executeTakeFirst()
      : await owned(db, ownerId)
          .portfolios()
          .select("portfolios.benchmark_asset_id as id")
          .where("portfolios.id", "=", portfolioId)
          .executeTakeFirst();
  if (!chosen?.id) return null;
  const row = await db
    .selectFrom("assets")
    .select(["id", "name", "ticker", "price_key"])
    .where("id", "=", chosen.id)
    .executeTakeFirst();
  if (!row) return null;
  return {
    assetId: row.id,
    name: row.name,
    ticker: row.ticker,
    isIndex: row.price_key?.startsWith("INDEX/") === true,
  };
}

/** Every benchmark of the owner: the Total's and the portfolios'. */
export async function benchmarkIds(db: Db, ownerId: number): Promise<number[]> {
  const total = await db
    .selectFrom("users")
    .select("benchmark_asset_id as id")
    .where("id", "=", ownerId)
    .execute();
  const rest = await owned(db, ownerId)
    .portfolios()
    .select("portfolios.benchmark_asset_id as id")
    .execute();
  return [...new Set([...total, ...rest].flatMap((r) => (r.id === null ? [] : [r.id])))];
}

export async function setBenchmark(
  db: Db,
  ownerId: number,
  portfolioId: number | null,
  assetId: number | null,
): Promise<void> {
  if (portfolioId === null) {
    await db
      .updateTable("users")
      .set({ benchmark_asset_id: assetId })
      .where("id", "=", ownerId)
      .execute();
  } else {
    await db
      .updateTable("portfolios")
      .set({ benchmark_asset_id: assetId })
      .where("id", "=", portfolioId)
      .where("owner_id", "=", ownerId)
      .execute();
  }
}

export interface BenchmarkCandidate {
  readonly kind: "index" | "security";
  readonly name: string;
  readonly ticker: string | null;
  readonly isin: string | null;
  readonly type: AssetType | null;
  /** index: what to send back to choose it. */
  readonly entityValue: string | null;
  /** security: set when it is already known. */
  readonly assetId: number | null;
}

/** Known securities first, then the source's indices, ETFs and shares. */
export async function searchBenchmarks(
  db: Db,
  prices: Prices,
  ownerId: number,
  query: string,
): Promise<BenchmarkCandidate[]> {
  const q = query.toLowerCase();
  const known = await owned(db, ownerId)
    .assets()
    .leftJoin("asset_isins", "asset_isins.asset_id", "assets.id")
    .select(["assets.id", "assets.name", "assets.ticker", "assets.type", "asset_isins.isin"])
    .where("assets.type", "<>", "bond")
    .orderBy("assets.name")
    .execute();
  const out = new Map<number, BenchmarkCandidate>();
  const isins = new Set<string>();
  for (const a of known) {
    if (![a.name, a.ticker ?? "", a.isin ?? ""].some((s) => s.toLowerCase().includes(q))) continue;
    if (!out.has(a.id) && out.size >= 5) continue;
    if (a.isin) isins.add(a.isin);
    if (out.has(a.id)) continue;
    out.set(a.id, {
      kind: "security",
      name: a.name,
      ticker: a.ticker,
      isin: a.isin,
      type: a.type,
      entityValue: null,
      assetId: a.id,
    });
  }
  const found = await prices.search.raw(query);
  const pick = (test: (r: OnvistaSearchResult) => boolean, max: number) =>
    found.filter(test).slice(0, max);
  const indices = pick((r) => r.entityType === "INDEX", 6).map(
    (r): BenchmarkCandidate => ({
      kind: "index",
      name: r.name,
      ticker: null,
      isin: r.isin,
      type: null,
      entityValue: r.entityValue,
      assetId: null,
    }),
  );
  const securities = pick(
    (r) =>
      r.isin !== null &&
      !isins.has(r.isin) &&
      (r.entityType === "STOCK" || (r.entityType === "FUND" && r.entitySubType === "ETF")),
    8,
  ).map(
    (r): BenchmarkCandidate => ({
      kind: "security",
      name: r.name,
      ticker: r.symbol,
      isin: r.isin,
      type: r.entityType === "STOCK" ? "stock" : "etf",
      entityValue: null,
      assetId: null,
    }),
  );
  return [...out.values(), ...indices, ...securities];
}

/**
 * Type and tax class are guesses here, which no one confirms: the row is for comparison only, until
 * someone adds the security through POST /assets.
 */
async function insertCompared(
  db: Db,
  asset: {
    type: AssetType;
    name: string;
    ticker: string | null;
    exchange: string | null;
    currency: string;
    provider: "borsa_italiana" | "onvista";
    priceKey: string;
  },
): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const existing = await trx
      .selectFrom("assets")
      .select("id")
      .where("owner_id", "is", null)
      .where("price_provider", "=", asset.provider)
      .where("price_key", "=", asset.priceKey)
      .executeTakeFirst();
    if (existing) return existing.id;
    const { id } = await trx
      .insertInto("assets")
      .values({
        owner_id: null,
        type: asset.type,
        name: asset.name,
        ticker: asset.ticker,
        exchange: asset.exchange,
        quote_currency: asset.currency,
        tax_class: "standard",
        price_provider: asset.provider,
        price_key: asset.priceKey,
        compare_only: 1,
        created_at: new Date().toISOString(),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return id;
  });
}

/** The asset of an index of the source, created when new; null when the source has no series. */
export async function indexAsset(db: Db, prices: Prices, entityValue: string) {
  const index = await prices.search.resolveIndex(entityValue);
  if (!index) return null;
  return insertCompared(db, { ...index, type: "etf", ticker: null, provider: "onvista" });
}

/** The asset of a security, created when new; null when no source has its prices. */
export async function securityAsset(db: Db, prices: Prices, ownerId: number, isin: string) {
  const existing = await owned(db, ownerId)
    .assets()
    .innerJoin("asset_isins", "asset_isins.asset_id", "assets.id")
    .select(["assets.id", "assets.type"])
    .where("asset_isins.isin", "=", isin)
    .executeTakeFirst();
  if (existing) return existing.type === "bond" ? null : existing.id;
  const c = await prices.search.resolveIsin(isin);
  if (!c?.provider || !c.priceKey || !c.currency || !c.type || c.type === "bond") return null;
  return insertCompared(db, {
    type: c.type,
    name: c.name,
    ticker: c.ticker,
    exchange: c.exchange,
    currency: c.currency,
    provider: c.provider,
    priceKey: c.priceKey,
  });
}

export async function benchmarkInput(db: Db, assetId: number): Promise<BenchmarkInput> {
  const closes: DatedPrice[] = await db
    .selectFrom("daily_prices")
    .select(["date", "close as price"])
    .where("asset_id", "=", assetId)
    .orderBy("date")
    .execute();
  const asset = await db
    .selectFrom("assets")
    .leftJoin("latest_prices", "latest_prices.asset_id", "assets.id")
    .select(["assets.quote_currency", "latest_prices.price", "latest_prices.as_of"])
    .where("assets.id", "=", assetId)
    .executeTakeFirstOrThrow();
  const prices = [...closes];
  if (asset.price !== null && asset.as_of !== null) {
    // The latest quote stands for its day, unless a newer close has arrived since.
    const date = romeDate(new Date(asset.as_of));
    const last = prices.at(-1);
    if (!last || date >= last.date) {
      if (last?.date === date) prices.pop();
      prices.push({ date, price: asset.price });
    }
  }
  const rates =
    asset.quote_currency === "EUR"
      ? null
      : await db
          .selectFrom("fx_rates")
          .select(["date", "rate"])
          .where("currency", "=", asset.quote_currency)
          .orderBy("date")
          .execute();
  return { prices, rates };
}

/** The benchmark aligned with the points of a horizon. */
export function benchmarkOver(
  input: BenchmarkInput,
  p: { readonly start: string; readonly points: readonly { readonly date: string }[] },
  dayOnly: boolean,
): BenchmarkSeries | null {
  // Over one session, a benchmark without a price of it would read as no change at all.
  if (dayOnly && !input.prices.some((x) => x.date > p.start)) return null;
  return benchmarkSeries(
    input,
    p.start,
    p.points.map((x) => x.date),
  );
}

/** Return since the previous close at each instant of the session; null without bars in it. */
export function benchmarkSession(
  input: BenchmarkInput,
  series: BenchmarkSeries,
  start: string,
  session: string,
  bars: readonly IntradayBar[],
  instants: readonly string[],
): string[] | null {
  const own = bars.filter((b) => romeDate(new Date(b.at)) === session);
  if (own.length === 0 || series.since !== start) return null;
  const rate = input.rates?.at(-1)?.rate ?? "1";
  const base = dec(series.basePrice).times(dec(rate));
  let i = -1;
  return instants.map((at) => {
    while (i + 1 < own.length && (own[i + 1] as IntradayBar).at <= at) i++;
    const bar = own[i];
    return bar ? round(toDecimalString(dec(bar.price).div(base).minus(1)), 6) : "0";
  });
}
