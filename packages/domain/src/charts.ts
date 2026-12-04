import type { Decimal } from "decimal.js";
import { dateOf, dayNumber } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import { computePosition, priceFactor, processingOrder, type TradeType } from "./position.ts";
import { performance } from "./returns.ts";
import {
  isStale,
  priceSplits,
  type SeriesDay,
  type SeriesPosition,
  unitPricerIn,
} from "./series.ts";
import { combineSeries } from "./statistics.ts";

/**
 * Calculation engine: the charts of M17 that are about single securities (docs/domain.md, "Price
 * and purchases of a security" and "Positions map"). No I/O.
 */

const ZERO = dec("0");
const ONE = dec("1");
const S = toDecimalString;

export interface PriceChartPoint {
  readonly date: string;
  /** EUR per unit of today (percent of nominal for a bond); null before any price. */
  readonly price: DecimalString | null;
  /** Average cost in the same unit; null while nothing is held. */
  readonly average: DecimalString | null;
  /** The price is more than five weekdays older than the day. */
  readonly stale: boolean;
}

export interface PriceChartTrade {
  readonly date: string;
  readonly type: TradeType;
  /** In units of today. */
  readonly quantity: DecimalString;
  /** Its own price and rate, per unit of today; fees left out. */
  readonly price: DecimalString;
}

export interface PriceChart {
  readonly points: readonly PriceChartPoint[];
  readonly trades: readonly PriceChartTrade[];
}

/** What one position (the security in one portfolio) held after each day with movements. */
interface Holding {
  readonly steps: readonly { day: number; quantity: Decimal; cost: Decimal }[];
  readonly splits: readonly { day: number; ratio: Decimal }[];
}

function holdingOf(position: SeriesPosition): Holding {
  const ordered = processingOrder(position.movements);
  const { steps } = computePosition(position.type, ordered);
  const byDay = new Map<number, { day: number; quantity: Decimal; cost: Decimal }>();
  for (const [i, m] of ordered.entries()) {
    const step = steps[i];
    const day = dayNumber(m.date);
    if (step) byDay.set(day, { day, quantity: dec(step.quantity), cost: dec(step.totalCost) });
  }
  // The same splits as its prices: its own, and those recorded in another portfolio while this one
  // held nothing (it could not record them), so that price, trades and average share one unit.
  const splits = priceSplits(position).map((s) => ({ day: dayNumber(s.date), ratio: s.ratio }));
  return { steps: [...byDay.values()], splits };
}

/** u(d): the splits dated after `day` and up to `today`, as one ratio. */
function unitsAfter(holding: Holding, day: number, today: number): Decimal {
  let u = ONE;
  for (const s of holding.splits) if (s.day > day && s.day <= today) u = u.times(s.ratio);
  return u;
}

/**
 * Price, average cost and trades of one security over the horizon (start, end], everything per
 * unit as units are on `today`. `positions`: the security in each portfolio of the scope. Null
 * when the security has no movement by `end`, or the horizon is empty.
 */
export function priceChart(
  positions: readonly SeriesPosition[],
  start: string | null,
  end: string,
  today: string,
): PriceChart | null {
  const pricing = positions[0];
  let first: string | null = null;
  for (const p of positions) {
    for (const m of p.movements) if (first === null || m.date < first) first = m.date;
  }
  if (!pricing || first === null || first > end) return null;
  const before = dateOf(dayNumber(first) - 1);
  const s = start === null || start < before ? before : start;
  if (end <= s) return null;
  const todayDay = dayNumber(today);
  const from = Math.max(dayNumber(s), dayNumber(first));
  const to = dayNumber(end);
  const priceOf = unitPricerIn(pricing, today);
  const factor = priceFactor(pricing.type);
  const holdings = positions.map(holdingOf);

  const points: PriceChartPoint[] = [];
  for (let day = from; day <= to; day++) {
    const date = dateOf(day);
    let quantity = ZERO;
    let cost = ZERO;
    for (const h of holdings) {
      let last: Holding["steps"][number] | undefined;
      for (const step of h.steps) {
        if (step.day > day) break;
        last = step;
      }
      if (!last || last.quantity.isZero()) continue;
      quantity = quantity.plus(last.quantity.times(unitsAfter(h, day, todayDay)));
      cost = cost.plus(last.cost);
    }
    const priced = priceOf(date);
    points.push({
      date,
      price: priced ? S(priced.price) : null,
      average: quantity.isZero() ? null : S(cost.div(quantity).div(factor)),
      stale: priced ? isStale(priced.priceDate, date) : false,
    });
  }

  const trades: PriceChartTrade[] = [];
  for (const [i, p] of positions.entries()) {
    const h = holdings[i] as Holding;
    for (const m of processingOrder(p.movements)) {
      if (m.type !== "buy" && m.type !== "sell" && m.type !== "redemption") continue;
      if (m.date <= s || m.date > end) continue;
      const u = unitsAfter(h, dayNumber(m.date), todayDay);
      trades.push({
        date: m.date,
        type: m.type,
        quantity: S(dec(m.quantity).times(u)),
        price: S(dec(m.price).div(dec(m.fxRate)).div(u)),
      });
    }
  }
  trades.sort((a, b) => a.date.localeCompare(b.date));
  return { points, trades };
}

export interface MapCell {
  readonly security: string;
  /** At the end of the horizon, EUR. */
  readonly value: DecimalString;
  /** Share of the value of all the cells. */
  readonly weight: DecimalString;
  /** TWR of its own series over the horizon. */
  readonly return: DecimalString;
  /** Its change over the horizon, EUR. */
  readonly contribution: DecimalString;
}

/**
 * The positions map (domain.md): one cell per security with a value above 0 at `end`, largest
 * first. Positions with the same `security` are one series. Each `days` ends on the same day.
 */
export function positionsMap(
  positions: readonly { readonly security: string; readonly days: readonly SeriesDay[] }[],
  start: string | null,
  end: string,
): MapCell[] {
  const bySecurity = new Map<string, SeriesDay[][]>();
  for (const p of positions) {
    bySecurity.set(p.security, [...(bySecurity.get(p.security) ?? []), [...p.days]]);
  }
  const cells: { security: string; value: Decimal; twr: string; change: string }[] = [];
  for (const [security, list] of bySecurity) {
    const own = combineSeries(list);
    const first = own[0];
    if (!first || end < first.date) continue;
    const value = own[dayNumber(end) - dayNumber(first.date)]?.value ?? own.at(-1)?.value ?? ZERO;
    if (!value.greaterThan(ZERO)) continue;
    const perf = performance(own, start, end, false);
    cells.push({ security, value, twr: perf?.twr ?? "0", change: perf?.change ?? "0" });
  }
  const total = cells.reduce((a, c) => a.plus(c.value), ZERO);
  return cells
    .sort((a, b) => b.value.comparedTo(a.value))
    .map((c) => ({
      security: c.security,
      value: S(c.value),
      weight: S(c.value.div(total)),
      return: c.twr,
      contribution: c.change,
    }));
}
