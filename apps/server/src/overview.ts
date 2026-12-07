import {
  type AssetType,
  computePosition,
  dec,
  incomeBetween,
  latentTax,
  type PositionState,
  priceOn,
  type TaxClass,
  toDecimalString,
  totals,
  valuePosition,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import { toMovements, toTaxes } from "./positions.ts";
import { romeDate } from "./prices/time.ts";
import {
  assetPricing,
  type MovementRow,
  ownerMovements,
  type PriceSource,
  positionGroups,
  rateNow,
  seriesPosition,
} from "./valuation.ts";

export interface PositionView {
  readonly assetId: number;
  readonly name: string;
  readonly ticker: string | null;
  readonly isin: string | null;
  readonly type: AssetType;
  readonly currency: string;
  readonly quantity: string;
  readonly totalCost: string;
  readonly averagePrice: string;
  readonly price: string;
  readonly priceAsOf: string | null;
  readonly priceSource: PriceSource;
  readonly fxRate: string;
  readonly value: string;
  readonly gain: string;
  readonly gainPercent: string;
  readonly realisedGain: string;
  /** Net dividends and coupons plus accrued interest, EUR. */
  readonly incomeReceived: string;
  /** Withholding on its dividends and coupons, EUR. */
  readonly taxWithheld: string;
  readonly taxClass: TaxClass;
  /** Estimated tax on the unrealised gain, summed over portfolios without offsetting. EUR. */
  readonly latentTax: string;
}

export interface PortfolioSummary {
  readonly id: number;
  readonly name: string;
  readonly value: string;
  readonly investedCapital: string;
  readonly gain: string;
  readonly gainPercent: string;
  readonly positionCount: number;
}

export interface Overview {
  readonly value: string;
  readonly investedCapital: string;
  readonly netDeposits: string;
  readonly gain: string;
  readonly gainPercent: string;
  /** Value − net deposits + income received. */
  readonly totalGain: string;
  /** Total gain over net deposits; null when they are 0 or less. */
  readonly totalGainPercent: string | null;
  readonly realisedGain: string;
  /** Realised gain over the cost of what was sold; null when nothing was sold. */
  readonly realisedPercent: string | null;
  /** Net dividends and coupons plus accrued interest, since the first movement. */
  readonly incomeReceived: string;
  /** The same, for movements dated in the current calendar year (Rome). */
  readonly incomeThisYear: string;
  /** Tax movements plus tax withheld on income. */
  readonly taxesPaid: string;
  /** Estimated tax on unrealised gains (domain.md "Latent tax estimate"), EUR. */
  readonly latentTax: string;
  /** Time of the most recent price among open positions; null when none has a provider price. */
  readonly pricesAsOf: string | null;
  readonly positions: PositionView[];
  /** Positions with nothing held any more, for their realised gain and income. */
  readonly closedPositions: PositionView[];
  readonly portfolios: PortfolioSummary[];
}

/** Every position (one asset in one portfolio) of `rows` at today's prices, closed ones included. */
export async function valuePositions(
  db: Db,
  ownerId: number,
  rows: readonly MovementRow[],
  everything: readonly MovementRow[],
  today: string,
) {
  const assetIds = [
    ...new Set(rows.flatMap((r) => (r.asset_id === null || r.type === "tax" ? [] : [r.asset_id]))),
  ];
  const assets = await assetPricing(db, ownerId, assetIds, everything, "last");
  return positionGroups(rows, assets).map((g) => {
    const position = seriesPosition(g, everything);
    const { state } = computePosition(position.type, position.movements);
    const price = priceOn(position, today)?.price ?? "0";
    const fxRate = rateNow(g.asset);
    const valuation = valuePosition(position.type, state, price, fxRate);
    return {
      portfolioId: g.portfolioId,
      asset: g.asset,
      rows: g.rows,
      movements: position.movements,
      state,
      price,
      fxRate,
      valuation,
      latentTax: latentTax(valuation.gain, g.asset.taxClass, position.type),
    };
  });
}

/**
 * Headline numbers and positions for one portfolio, or for all of the owner's portfolios (Total
 * view: values and costs summed, never averaged). domain.md "Headline numbers".
 */
export async function overview(
  db: Db,
  ownerId: number,
  portfolioId: number | null,
): Promise<Overview> {
  const o = owned(db, ownerId);
  let pq = o
    .portfolios()
    .select(["portfolios.id", "portfolios.name"])
    .orderBy("portfolios.position")
    .orderBy("portfolios.id");
  if (portfolioId !== null) pq = pq.where("portfolios.id", "=", portfolioId);
  const portfolios = await pq.execute();

  // Trade prices come from every portfolio of the owner, so both views value alike.
  const everything = await ownerMovements(db, ownerId);
  const all =
    portfolioId === null ? everything : everything.filter((r) => r.portfolio_id === portfolioId);
  const taxes = toTaxes(all);
  const rows = all.filter((r) => r.asset_id !== null && r.type !== "tax");
  const today = romeDate(new Date());
  const year = today.slice(0, 4);
  const incomeThisYear = incomeBetween(toMovements(rows), `${year}-01-01`, `${year}-12-31`);

  const valued = await valuePositions(db, ownerId, rows, everything, today);

  const summaryOf = (list: typeof valued, portfolio: number | null) =>
    totals(
      list.map((v) => ({ state: v.state, valuation: v.valuation })),
      portfolio === null ? taxes : toTaxes(all.filter((r) => r.portfolio_id === portfolio)),
    );
  const total = summaryOf(valued, null);

  // Positions table: per asset, summed over the selected portfolios.
  const perAsset = new Map<number, typeof valued>();
  for (const v of valued) perAsset.set(v.asset.id, [...(perAsset.get(v.asset.id) ?? []), v]);
  const positions: PositionView[] = [];
  const closedPositions: PositionView[] = [];
  let pricesAsOf: string | null = null;
  for (const list of perAsset.values()) {
    const first = list[0];
    if (!first) continue;
    const a = first.asset;
    const q = list.reduce((s, v) => s.plus(dec(v.state.quantity)), dec("0"));
    const k = list.reduce((s, v) => s.plus(dec(v.state.totalCost)), dec("0"));
    const sumOf = (pick: (st: PositionState) => string) =>
      list.reduce((s, v) => s.plus(dec(pick(v.state))), dec("0"));
    const r = sumOf((st) => st.realisedGain);
    const income = {
      realisedGain: toDecimalString(r),
      incomeReceived: toDecimalString(
        sumOf((st) => st.netIncome).plus(sumOf((st) => st.accruedIncome)),
      ),
      taxWithheld: toDecimalString(sumOf((st) => st.taxWithheld)),
    };
    const base = {
      assetId: a.id,
      name: a.name,
      ticker: a.ticker,
      isin: a.isin,
      type: a.type,
      currency: a.currency,
      price: first.price,
      priceAsOf: a.known?.asOf ?? null,
      priceSource: a.known?.source ?? "trade",
      fxRate: first.fxRate,
      taxClass: a.taxClass,
      latentTax: toDecimalString(list.reduce((s, v) => s.plus(dec(v.latentTax)), dec("0"))),
      ...income,
    };
    if (q.isZero()) {
      closedPositions.push({
        ...base,
        quantity: "0",
        totalCost: "0",
        averagePrice: "0",
        value: "0",
        gain: "0",
        gainPercent: "0",
      });
      continue;
    }
    const value = list.reduce((s, v) => s.plus(dec(v.valuation.value)), dec("0"));
    const gain = value.minus(k);
    const factor = a.type === "bond" ? dec("100") : dec("1");
    if (
      a.known &&
      (a.known.source === "latest" || a.known.source === "close") &&
      (pricesAsOf === null || a.known.asOf > pricesAsOf)
    ) {
      pricesAsOf = a.known.asOf;
    }
    positions.push({
      ...base,
      quantity: toDecimalString(q),
      totalCost: toDecimalString(k),
      averagePrice: toDecimalString(k.div(q).times(factor)),
      value: toDecimalString(value),
      gain: toDecimalString(gain),
      gainPercent: toDecimalString(k.isZero() ? k : gain.div(k)),
    });
  }
  positions.sort((x, y) => dec(y.value).comparedTo(dec(x.value)));

  return {
    value: total.value,
    investedCapital: total.investedCapital,
    netDeposits: total.netDeposits,
    gain: total.gain,
    gainPercent: total.gainPercent,
    totalGain: total.totalGain,
    totalGainPercent: total.totalGainPercent,
    realisedPercent: total.realisedPercent,
    realisedGain: total.realisedGain,
    incomeReceived: total.incomeReceived,
    incomeThisYear,
    taxesPaid: total.taxesPaid,
    latentTax: toDecimalString(valued.reduce((s, v) => s.plus(dec(v.latentTax)), dec("0"))),
    pricesAsOf,
    positions,
    closedPositions,
    portfolios: portfolios.map((p) => {
      const mine = valued.filter((v) => v.portfolioId === p.id);
      const s = summaryOf(mine, p.id);
      return {
        id: p.id,
        name: p.name,
        value: s.value,
        investedCapital: s.investedCapital,
        gain: s.gain,
        gainPercent: s.gainPercent,
        positionCount: mine.filter((v) => !dec(v.state.quantity).isZero()).length,
      };
    }),
  };
}
