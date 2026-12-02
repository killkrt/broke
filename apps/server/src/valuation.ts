import {
  type AssetType,
  type CalendarPosition,
  type DatedPrice,
  type DatedRate,
  processingOrder,
  type SeriesPosition,
  type TaxClass,
  type TradeForPrice,
  tradePrices,
  tradeRates,
  withFallback,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import { ENGINE_COLUMNS, type EngineRow, toMovements } from "./positions.ts";
import { romeDate, sessionClose } from "./prices/time.ts";

/** Where the price used for a position's value comes from, most to least current. */
export type PriceSource = "latest" | "close" | "manual" | "trade";

export type MovementRow = EngineRow & {
  portfolio_id: number;
  asset_id: number | null;
  currency: string;
};

/** Every movement of the owner, in all portfolios. */
export function ownerMovements(db: Db, ownerId: number): Promise<MovementRow[]> {
  return owned(db, ownerId)
    .movements()
    .select([
      "movements.portfolio_id",
      "movements.asset_id",
      "movements.currency",
      ...ENGINE_COLUMNS.map((c) => `movements.${c}` as const),
    ])
    .execute();
}

/** What valuing one asset takes (domain.md "Valuation series"), the same for overview and charts. */
export interface AssetPricing {
  readonly id: number;
  readonly name: string;
  readonly ticker: string | null;
  readonly isin: string | null;
  readonly type: AssetType;
  readonly currency: string;
  readonly taxClass: TaxClass;
  readonly bond: CalendarPosition["bond"];
  readonly inputs: Pick<
    SeriesPosition,
    "prices" | "restatable" | "tradePrices" | "rates" | "tradeRates"
  >;
  /** The most recent known price; null when the asset has none and trades are used. */
  readonly known: {
    readonly price: string;
    readonly asOf: string;
    readonly source: PriceSource;
  } | null;
}

/**
 * Prices and rates of the given assets. `closes: "last"` loads only the most recent close, enough
 * to value positions today; `"all"` loads the whole history for the series.
 */
export async function assetPricing(
  db: Db,
  ownerId: number,
  ids: readonly number[],
  movements: readonly MovementRow[],
  closes: "last" | "all",
): Promise<Map<number, AssetPricing>> {
  const out = new Map<number, AssetPricing>();
  if (ids.length === 0) return out;
  const rows = await owned(db, ownerId)
    .assets()
    .leftJoin("latest_prices", "latest_prices.asset_id", "assets.id")
    .select([
      "assets.id",
      "assets.name",
      "assets.ticker",
      "assets.type",
      "assets.quote_currency",
      "assets.price_provider",
      "assets.tax_class",
      "assets.maturity_date",
      "assets.coupon_rate",
      "assets.coupon_frequency",
      "latest_prices.price as latest",
      "latest_prices.as_of as latestAt",
    ])
    .where("assets.id", "in", ids)
    .execute();
  const isins = await db
    .selectFrom("asset_isins")
    .selectAll()
    .where("asset_id", "in", ids)
    .orderBy("isin")
    .execute();
  const currencies = [...new Set(rows.map((r) => r.quote_currency))].filter((c) => c !== "EUR");
  const rates = new Map<string, DatedRate[]>();
  for (const currency of currencies) {
    rates.set(
      currency,
      await db
        .selectFrom("fx_rates")
        .select(["date", "rate"])
        .where("currency", "=", currency)
        .orderBy("date")
        .execute(),
    );
  }

  // Any trade in a currency tells its rate, whichever security it was on.
  const allTrades = tradesOf(null, movements);

  for (const r of rows) {
    let closeQuery = db
      .selectFrom("daily_prices")
      .select(["date", "close as price"])
      .where("asset_id", "=", r.id)
      .orderBy("date", "desc");
    if (closes === "last") closeQuery = closeQuery.limit(1);
    const prices: DatedPrice[] = (await closeQuery.execute()).reverse();
    const manual = r.price_provider === "manual";
    const lastClose = prices.at(-1);
    let known: AssetPricing["known"] = lastClose
      ? {
          price: lastClose.price,
          asOf: sessionClose(lastClose.date),
          source: manual ? "manual" : "close",
        }
      : null;
    if (r.latest !== null && r.latestAt !== null) {
      // The latest quote stands for its day, unless a newer close has arrived since.
      const date = romeDate(new Date(r.latestAt));
      if (!lastClose || date >= lastClose.date) {
        if (lastClose?.date === date) prices.pop();
        prices.push({ date, price: r.latest });
        known = { price: r.latest, asOf: r.latestAt, source: manual ? "manual" : "latest" };
      }
    }
    const trades = tradesOf(r.id, movements);
    const own = rates.get(r.quote_currency) ?? null;
    const fallback = own ? tradeRates(allTrades, r.quote_currency) : [];
    out.set(r.id, {
      id: r.id,
      name: r.name,
      ticker: r.ticker,
      isin: isins.find((i) => i.asset_id === r.id)?.isin ?? null,
      type: r.type,
      currency: r.quote_currency,
      taxClass: r.tax_class,
      bond:
        r.maturity_date !== null && r.coupon_rate !== null && r.coupon_frequency !== null
          ? { maturity: r.maturity_date, rate: r.coupon_rate, frequency: r.coupon_frequency }
          : null,
      known,
      inputs: {
        prices,
        restatable: !manual,
        tradePrices: tradePrices(trades, r.quote_currency, withFallback(own ?? [], fallback)),
        rates: own,
        tradeRates: fallback,
      },
    });
  }
  return out;
}

/** Trades of one asset, or of every asset. */
function tradesOf(assetId: number | null, movements: readonly MovementRow[]): TradeForPrice[] {
  const trades = movements.filter(
    (m) => m.price !== null && (assetId === null || m.asset_id === assetId),
  );
  return processingOrder(trades.map((m) => ({ ...m, sequence: m.id }))).map((m) => ({
    date: m.date,
    price: m.price as string,
    currency: m.currency,
    fxRate: m.fx_rate,
  }));
}

/** The rate used today: the last ECB one, else the last trade in that currency; 1 for EUR. */
export function rateNow(a: AssetPricing): string {
  if (a.inputs.rates === null) return "1";
  return a.inputs.rates.at(-1)?.rate ?? a.inputs.tradeRates.at(-1)?.rate ?? "1";
}

/**
 * Today's rate of any currency the owner has movements in: the last ECB one, else that of the last
 * movement in it, receipts included; 1 for EUR.
 */
export async function tradeRatesNow(
  db: Db,
  movements: readonly MovementRow[],
): Promise<(currency: string) => string> {
  const currencies = [...new Set(movements.map((m) => m.currency))].filter((c) => c !== "EUR");
  const rates = new Map<string, string>();
  for (const currency of currencies) {
    const last = await db
      .selectFrom("fx_rates")
      .select("rate")
      .where("currency", "=", currency)
      .orderBy("date", "desc")
      .limit(1)
      .executeTakeFirst();
    const own = movements
      .filter((m) => m.currency === currency)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
      .at(-1)?.fx_rate;
    const rate = last?.rate ?? own;
    if (rate !== undefined) rates.set(currency, rate);
  }
  return (currency) => rates.get(currency) ?? "1";
}

export interface PositionGroup {
  readonly portfolioId: number;
  readonly asset: AssetPricing;
  readonly rows: MovementRow[];
}

/** One group per (portfolio, asset): cost bases are independent per portfolio (concept). */
export function positionGroups(
  rows: readonly MovementRow[],
  assets: ReadonlyMap<number, AssetPricing>,
): PositionGroup[] {
  const byKey = new Map<string, PositionGroup>();
  for (const r of rows) {
    if (r.asset_id === null || r.type === "tax") continue;
    const asset = assets.get(r.asset_id);
    if (!asset) continue;
    const key = `${r.portfolio_id}:${r.asset_id}`;
    const group = byKey.get(key);
    if (group) group.rows.push(r);
    else byKey.set(key, { portfolioId: r.portfolio_id, asset, rows: [r] });
  }
  return [...byKey.values()];
}

/** `everything`: the owner's movements in all portfolios. */
export function seriesPosition(
  group: PositionGroup,
  everything: readonly MovementRow[],
): SeriesPosition {
  const otherSplits = everything.filter(
    (m) =>
      m.type === "split" && m.asset_id === group.asset.id && m.portfolio_id !== group.portfolioId,
  );
  return {
    otherSplits: toMovements(otherSplits).filter((m) => m.type === "split"),
    type: group.asset.type,
    movements: toMovements(group.rows),
    ...group.asset.inputs,
  };
}
