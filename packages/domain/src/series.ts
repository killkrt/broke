import type { Decimal } from "decimal.js";
import { dateOf, dayNumber, weekdaysBetween } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import {
  type AssetMovement,
  type AssetType,
  computePosition,
  isIncome,
  priceFactor,
  processingOrder,
  type Split,
} from "./position.ts";

/**
 * Calculation engine, part 2: the daily valuation series (docs/domain.md, "Valuation series").
 * No I/O.
 */

/** A price known on a date, in the asset currency (% of nominal for bonds). */
export interface DatedPrice {
  readonly date: string;
  readonly price: DecimalString;
}

/** Units of the currency per 1 EUR. */
export interface DatedRate {
  readonly date: string;
  readonly rate: DecimalString;
}

export interface SeriesPosition {
  readonly type: AssetType;
  /** Movements of the asset in one portfolio. */
  readonly movements: readonly AssetMovement[];
  /** Known prices, oldest first, one per date. */
  readonly prices: readonly DatedPrice[];
  /** True for provider prices, which the source may restate after a split; false for manual ones. */
  readonly restatable: boolean;
  /** Splits of the asset recorded in the owner's other portfolios. */
  readonly otherSplits?: readonly Split[];
  /** Prices of the owner's trades, oldest first: used before the first known price. */
  readonly tradePrices: readonly DatedPrice[];
  /** ECB rates of the asset currency, oldest first; null when it is EUR. */
  readonly rates: readonly DatedRate[] | null;
  /** Rates of the owner's trades in that currency, oldest first: used before the first ECB rate. */
  readonly tradeRates: readonly DatedRate[];
}

export interface SeriesDay {
  readonly date: string;
  readonly value: Decimal;
  /** B: buy costs, fees included. EUR, like every amount here. */
  readonly deposits: Decimal;
  /** S: sell and redemption proceeds, net of fees. */
  readonly withdrawals: Decimal;
  /** I: net income and accrued interest. */
  readonly income: Decimal;
  /** K: invested capital, the cost of what is held after the movements of the day. */
  readonly cost: Decimal;
  /** Date of the oldest price in use, when stale prices make up most of the value. */
  readonly staleSince: string | null;
}

/** Weekdays without a price after which a price counts as stale (design.md "Missing prices"). */
const STALE_AFTER_WEEKDAYS = 5;

const ZERO = dec("0");
const ONE = dec("1");

interface Step {
  readonly day: number;
  readonly value: Decimal;
}

/** The fallback points before the first primary one, then the primary points. */
export function withFallback<T extends { date: string }>(
  primary: readonly T[],
  fallback: readonly T[],
): T[] {
  const first = primary[0]?.date;
  const before = first === undefined ? fallback : fallback.filter((p) => p.date < first);
  return [...before, ...primary];
}

interface SplitAt {
  readonly date: string;
  /** new / old */
  readonly ratio: Decimal;
}

function splitsOf(movements: readonly AssetMovement[]): SplitAt[] {
  return processingOrder(movements).flatMap((m) =>
    m.type === "split" ? [{ date: m.date, ratio: dec(m.splitNew).div(dec(m.splitOld)) }] : [],
  );
}

/** The same split recorded in another portfolio on a slightly different date. */
const SAME_SPLIT_DAYS = 30;

/**
 * The splits that concern the prices of a position: its own, and those recorded in the owner's
 * other portfolios while this one held nothing.
 */
export function priceSplits(
  position: Pick<SeriesPosition, "type" | "movements" | "otherSplits">,
): SplitAt[] {
  const own = splitsOf(position.movements);
  const others = position.otherSplits ?? [];
  if (others.length === 0) return own;
  const quantities = quantitySteps(position);
  const out = [...own];
  for (const s of splitsOf(others)) {
    const day = dayNumber(s.date);
    let held = ZERO;
    for (const q of quantities) if (q.day < day) held = q.value;
    const known = out.some(
      (o) => o.ratio.equals(s.ratio) && Math.abs(dayNumber(o.date) - day) <= SAME_SPLIT_DAYS,
    );
    if (held.isZero() && !known) out.push(s);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const distance = (j: Decimal) => (j.lessThan(ONE) ? ONE.div(j) : j);

/** Whether the source has restated the prices before this split (no jump at the split date). */
function isRestated(prices: readonly DatedPrice[], split: SplitAt): boolean {
  let before: DatedPrice | undefined;
  let after: DatedPrice | undefined;
  for (const p of prices) {
    if (p.date < split.date) before = p;
    else {
      after = p;
      break;
    }
  }
  // Nothing after the split yet: what is stored was published before it.
  if (!before || !after) return false;
  const a = dec(before.price);
  const b = dec(after.price);
  if (a.isZero() || b.isZero()) return true;
  const j = b.div(a);
  return !distance(j.times(split.ratio)).lessThan(distance(j));
}

/** Known prices, each per unit as units were on its own date. */
function inOwnUnits(
  prices: readonly DatedPrice[],
  splits: readonly SplitAt[],
  restatable: boolean,
): DatedPrice[] {
  if (!restatable || splits.length === 0) return [...prices];
  const restated = splits.filter((s) => isRestated(prices, s));
  if (restated.length === 0) return [...prices];
  return prices.map((p) => {
    let v = dec(p.price);
    for (const s of restated) if (s.date > p.date) v = v.times(s.ratio);
    return { date: p.date, price: toDecimalString(v) };
  });
}

/**
 * The price used on `date` (domain.md), per unit as units are on `unitsOn`; null when nothing is
 * known yet.
 */
export function priceOn(
  position: Pick<
    SeriesPosition,
    "type" | "movements" | "otherSplits" | "prices" | "restatable" | "tradePrices"
  >,
  date: string,
  unitsOn: string = date,
): DatedPrice | null {
  const splits = priceSplits(position);
  const points = withFallback(
    inOwnUnits(position.prices, splits, position.restatable),
    position.tradePrices,
  );
  let found: DatedPrice | null = null;
  for (const p of points) {
    if (p.date > date) break;
    found = p;
  }
  if (!found) return null;
  let v = dec(found.price);
  for (const s of splits) if (found.date < s.date && s.date <= unitsOn) v = v.div(s.ratio);
  return { date: found.date, price: toDecimalString(v) };
}

/** Quantity after each day that has movements. */
function quantitySteps(position: Pick<SeriesPosition, "type" | "movements">): Step[] {
  const ordered = processingOrder(position.movements);
  const { steps } = computePosition(position.type, ordered);
  const byDay = new Map<number, Decimal>();
  for (const [i, m] of ordered.entries()) {
    const step = steps[i];
    if (step) byDay.set(dayNumber(m.date), dec(step.quantity));
  }
  return [...byDay].map(([day, value]) => ({ day, value }));
}

interface Flows {
  deposits: Decimal;
  withdrawals: Decimal;
  income: Decimal;
}

function addFlows(into: Map<number, Flows>, position: SeriesPosition): void {
  const f = priceFactor(position.type);
  for (const m of position.movements) {
    if (m.type === "split") continue;
    const day = dayNumber(m.date);
    const flows = into.get(day) ?? { deposits: ZERO, withdrawals: ZERO, income: ZERO };
    const x = dec(m.fxRate);
    if (isIncome(m)) {
      flows.income = flows.income.plus(dec(m.grossAmount).minus(dec(m.taxWithheld)).div(x));
    } else {
      const gross = dec(m.quantity).times(dec(m.price)).times(f).div(x);
      const accrued = m.accruedInterest ? dec(m.accruedInterest).div(x) : ZERO;
      if (m.type === "buy") {
        flows.deposits = flows.deposits.plus(gross).plus(dec(m.fees));
        flows.income = flows.income.minus(accrued);
      } else {
        flows.withdrawals = flows.withdrawals.plus(gross).minus(dec(m.fees));
        flows.income = flows.income.plus(accrued);
      }
    }
    into.set(day, flows);
  }
}

/** Trades this far from the closes of their day mean a split nobody could record. */
const UNRECORDED_SPLIT = dec("1.5");
/** …provided all the trades of the holding agree within this ratio. */
const TRADES_AGREE = dec("1.3");
/** A close this many days before a trade is still good for the comparison. */
const CLOSE_DAYS = 7;

/**
 * Closed holdings whose prices the source restated for a split after the sale, which cannot be
 * recorded because nothing was held: the prices are brought back by the ratio between what the
 * owner traded at and the closes of those days (domain.md "Prices and splits").
 */
function closedHoldingScales(
  position: SeriesPosition,
  prices: readonly DatedPrice[],
  quantities: readonly Step[],
): { from: number; to: number; scale: Decimal }[] {
  if (!position.restatable || prices.length === 0) return [];
  const priceDays = prices.map((p) => dayNumber(p.date));
  const trades = new Map(position.tradePrices.map((t) => [dayNumber(t.date), dec(t.price)]));
  const ownDays = position.movements.flatMap((m) =>
    m.type === "buy" || m.type === "sell" ? [dayNumber(m.date)] : [],
  );
  const out: { from: number; to: number; scale: Decimal }[] = [];
  let from: number | null = null;
  for (const q of quantities) {
    if (from === null) from = q.day;
    if (!q.value.isZero()) continue;
    const ratios: Decimal[] = [];
    for (const day of ownDays) {
      if (day < from || day > q.day) continue;
      let i = -1;
      while (i + 1 < priceDays.length && (priceDays[i + 1] as number) <= day) i++;
      const close = i < 0 ? ZERO : dec((prices[i] as DatedPrice).price);
      const trade = trades.get(day);
      if (!trade || trade.isZero() || close.isZero()) continue;
      if (day - (priceDays[i] as number) > CLOSE_DAYS) continue;
      ratios.push(trade.div(close));
    }
    ratios.sort((a, b) => a.comparedTo(b));
    const low = ratios[0];
    const high = ratios.at(-1);
    const middle = ratios[Math.floor(ratios.length / 2)];
    if (
      low &&
      high &&
      middle &&
      high.div(low).lessThanOrEqualTo(TRADES_AGREE) &&
      distance(middle).greaterThanOrEqualTo(UNRECORDED_SPLIT)
    ) {
      out.push({ from, to: q.day, scale: middle });
    }
    from = null;
  }
  return out;
}

/** What every price of a position on a day is computed from (domain.md "Valuation series"). */
function pricing(position: SeriesPosition) {
  const splits = priceSplits(position).map((s) => ({ ...s, day: dayNumber(s.date) }));
  const known = inOwnUnits(position.prices, splits, position.restatable);
  const prices = withFallback(known, position.tradePrices);
  const firstKnown = known[0]?.date;
  const rates = position.rates ? withFallback(position.rates, position.tradeRates) : [];
  const quantities = quantitySteps(position);
  const scales = closedHoldingScales(position, known, quantities);
  const priceDays = prices.map((p) => dayNumber(p.date));
  return {
    splits,
    prices,
    priceDays,
    rates,
    rateDays: rates.map((r) => dayNumber(r.date)),
    quantities,
    /**
     * The price of `prices[ip]` on `day`, per unit as units are on that day, in the asset currency,
     * and the rate of `rates[ir]`; null before the first price.
     */
    at(ip: number, ir: number, day: number): { price: Decimal; rate: Decimal } | null {
      const point = prices[ip];
      if (!point) return null;
      let price = dec(point.price);
      for (const s of splits) {
        if ((priceDays[ip] as number) < s.day && s.day <= day) price = price.div(s.ratio);
      }
      if (firstKnown !== undefined && point.date >= firstKnown) {
        const closed = scales.find((c) => c.from <= day && day < c.to);
        if (closed) price = price.times(closed.scale);
      }
      // Before any known rate, the first one: the same choice as in tradePrices.
      const rate = position.rates ? dec(rates[Math.max(ir, 0)]?.rate ?? "1") : ONE;
      return { price, rate };
    },
  };
}

/** Index of the last of `days` (ascending) on or before `day`, -1 when none. */
function lastOnOrBefore(days: readonly number[], day: number): number {
  let lo = 0;
  let hi = days.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((days[mid] as number) <= day) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Walks one position's value day by day; recomputes only when an input changes. */
function valuer(position: SeriesPosition) {
  const f = priceFactor(position.type);
  const { splits, priceDays, rateDays, quantities, at } = pricing(position);
  let iq = -1;
  let ip = -1;
  let ir = -1;
  let is = -1;
  let value = ZERO;
  const next = (days: readonly number[], i: number, day: number) => {
    let k = i;
    while (k + 1 < days.length && (days[k + 1] as number) <= day) k++;
    return k;
  };
  const quantityDays = quantities.map((q) => q.day);
  const splitDays = splits.map((s) => s.day);

  return (day: number): { value: Decimal; priceDay: number | null } => {
    const q1 = next(quantityDays, iq, day);
    const p1 = next(priceDays, ip, day);
    const r1 = next(rateDays, ir, day);
    const s1 = next(splitDays, is, day);
    if (q1 !== iq || p1 !== ip || r1 !== ir || s1 !== is) {
      iq = q1;
      ip = p1;
      ir = r1;
      is = s1;
      const q = quantities[iq]?.value ?? ZERO;
      const priced = q.isZero() ? null : at(ip, ir, day);
      if (!priced) value = ZERO;
      else {
        value = q.times(priced.price).times(f);
        if (!priced.rate.equals(ONE)) value = value.div(priced.rate);
      }
    }
    return { value, priceDay: value.isZero() ? null : (priceDays[ip] ?? null) };
  };
}

/**
 * The value of one unit of the asset on `date`, in EUR, as the valuation series of the position
 * prices it (domain.md "Savings plan (PAC)", "Prices and units"): last known price, trade prices
 * before the first one, splits and closed-holding scales, the rate of that day. Null before any
 * price. Works on any day, held or not; for an asset the portfolio has never traded, pass a
 * position with no movements and no trade prices.
 */
export function unitPricer(position: SeriesPosition): (date: string) => Decimal | null {
  const f = priceFactor(position.type);
  const { priceDays, rateDays, at } = pricing(position);
  return (date) => {
    const day = dayNumber(date);
    const priced = at(lastOnOrBefore(priceDays, day), lastOnOrBefore(rateDays, day), day);
    if (!priced) return null;
    const value = priced.price.times(f);
    return priced.rate.equals(ONE) ? value : value.div(priced.rate);
  };
}

/**
 * The price used on a date per unit **as units are on `unitsOn`** (today), in EUR at the rate of
 * that date, with the date it was observed (domain.md "Price and purchases of a security"). For a
 * bond it is the percentage of nominal, divided by the rate. Null before any price. Pass a position
 * without trade prices to use known prices only.
 */
export function unitPricerIn(
  position: SeriesPosition,
  unitsOn: string,
): (date: string) => { price: Decimal; priceDate: string } | null {
  const { prices, priceDays, rateDays, at } = pricing(position);
  const unitsDay = dayNumber(unitsOn);
  return (date) => {
    const day = dayNumber(date);
    const ip = lastOnOrBefore(priceDays, day);
    // Units of `unitsOn`: every split after the price counts, whatever the date asked for.
    const priced = at(ip, lastOnOrBefore(rateDays, day), unitsDay);
    const point = prices[ip];
    if (!priced || !point) return null;
    return {
      price: priced.rate.equals(ONE) ? priced.price : priced.price.div(priced.rate),
      priceDate: point.date,
    };
  };
}

/** Whether a price observed on `priceDate` is stale on `date` (design.md "Missing prices"). */
export function isStale(priceDate: string, date: string): boolean {
  return weekdaysBetween(dayNumber(priceDate), dayNumber(date)) > STALE_AFTER_WEEKDAYS;
}

/** K of one position on a day: its total cost after the movements dated up to it. Days ascending. */
function coster(position: SeriesPosition): (day: number) => Decimal {
  const ordered = processingOrder(position.movements);
  const { steps } = computePosition(position.type, ordered);
  const byDay: { day: number; cost: Decimal }[] = [];
  for (const [i, m] of ordered.entries()) {
    const step = steps[i];
    if (!step) continue;
    const day = dayNumber(m.date);
    const lastStep = byDay.at(-1);
    if (lastStep?.day === day) byDay[byDay.length - 1] = { day, cost: dec(step.totalCost) };
    else byDay.push({ day, cost: dec(step.totalCost) });
  }
  let k = -1;
  return (day) => {
    while (k + 1 < byDay.length && (byDay[k + 1] as { day: number }).day <= day) k++;
    return byDay[k]?.cost ?? ZERO;
  };
}

/**
 * K′ of domain.md "Gain over a horizon", one per day from `start` to `to` (both included): the cost
 * of what is held as if every position held at the close of `start` had been bought that day at
 * its value.
 */
export function rebasedCost(
  positions: readonly SeriesPosition[],
  start: string,
  to: string,
): Decimal[] {
  const s = dayNumber(start);
  const e = dayNumber(to);
  const out: Decimal[] = Array.from({ length: Math.max(e - s + 1, 0) }, () => ZERO);
  for (const position of positions) {
    const ordered = processingOrder(position.movements);
    const { steps } = computePosition(position.type, ordered);
    let k = valuer(position)(s).value;
    /** The first day not yet written with the cost of this position. */
    let next = s;
    const fill = (until: number) => {
      if (!k.isZero()) {
        for (let d = next; d < until; d++) out[d - s] = (out[d - s] as Decimal).plus(k);
      }
      next = until;
    };
    for (const [i, m] of ordered.entries()) {
      const day = dayNumber(m.date);
      if (day <= s) continue;
      if (day > e) break;
      const after = steps[i];
      if (!after) continue;
      const before = steps[i - 1];
      if (m.type === "buy") {
        fill(day);
        k = k.plus(dec(after.totalCost).minus(dec(before?.totalCost ?? "0")));
      } else if (m.type === "sell" || m.type === "redemption") {
        fill(day);
        const left = dec(after.quantity);
        k = left.isZero() || !before ? ZERO : k.times(left).div(dec(before.quantity));
      }
    }
    fill(e + 1);
  }
  return out;
}

/**
 * One point per calendar day from the first movement to `to` (included). Empty without movements.
 */
export function valuationSeries(positions: readonly SeriesPosition[], to: string): SeriesDay[] {
  const flows = new Map<number, Flows>();
  for (const p of positions) addFlows(flows, p);
  let first: number | null = null;
  for (const p of positions) {
    for (const m of p.movements) {
      const d = dayNumber(m.date);
      if (first === null || d < first) first = d;
    }
  }
  const last = dayNumber(to);
  if (first === null || first > last) return [];

  const valuers = positions.map(valuer);
  const costs = positions.map(coster);
  const out: SeriesDay[] = [];
  for (let day = first; day <= last; day++) {
    let total = ZERO;
    const cost = costs.reduce((a, c) => a.plus(c(day)), ZERO);
    let stale = ZERO;
    let oldest: number | null = null;
    for (const v of valuers) {
      const { value, priceDay } = v(day);
      if (value.isZero()) continue;
      total = total.plus(value);
      if (priceDay !== null && weekdaysBetween(priceDay, day) > STALE_AFTER_WEEKDAYS) {
        stale = stale.plus(value);
        if (oldest === null || priceDay < oldest) oldest = priceDay;
      }
    }
    const f = flows.get(day);
    out.push({
      date: dateOf(day),
      value: total,
      deposits: f?.deposits ?? ZERO,
      withdrawals: f?.withdrawals ?? ZERO,
      income: f?.income ?? ZERO,
      cost,
      staleSince: oldest !== null && stale.times(2).greaterThan(total) ? dateOf(oldest) : null,
    });
  }
  return out;
}

/** A trade as the source of a fallback price. */
export interface TradeForPrice {
  readonly date: string;
  readonly price: DecimalString;
  readonly currency: string;
  readonly fxRate: DecimalString;
}

/**
 * Trades (in processing order) as prices in the asset's currency. One in another currency is
 * converted at its own rate and the asset currency's rate of that day (`rates`: ECB rates with the
 * trade rates before them; the first one when none is old enough).
 */
export function tradePrices(
  trades: readonly TradeForPrice[],
  assetCurrency: string,
  rates: readonly DatedRate[],
): DatedPrice[] {
  const byDate = new Map<string, DatedPrice>();
  for (const t of trades) {
    let price = t.price;
    if (t.currency !== assetCurrency) {
      let rate: DecimalString = "1";
      if (assetCurrency !== "EUR") {
        rate = rates[0]?.rate ?? "1";
        for (const r of rates) {
          if (r.date > t.date) break;
          rate = r.rate;
        }
      }
      price = toDecimalString(dec(t.price).div(dec(t.fxRate)).times(dec(rate)));
    }
    byDate.set(t.date, { date: t.date, price });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Trade rates in the asset currency, for days before the first ECB rate. */
export function tradeRates(trades: readonly TradeForPrice[], assetCurrency: string): DatedRate[] {
  const byDate = new Map<string, DatedRate>();
  for (const t of trades) {
    if (t.currency === assetCurrency) byDate.set(t.date, { date: t.date, rate: t.fxRate });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
