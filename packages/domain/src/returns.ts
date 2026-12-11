import { Decimal } from "decimal.js";
import { dateOf, dayNumber, monthsBefore, weekdayOf } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import { rebasedCost, type SeriesDay, type SeriesPosition } from "./series.ts";

/**
 * Calculation engine, part 2: returns over a horizon of the valuation series (docs/domain.md,
 * "Return measures" and "Horizons"). No I/O.
 */

const ZERO = dec("0");
const ONE = dec("1");

/** V_d − V_{d−1} − B_d + S_d + I_d for every day of the series. */
export function dailyChanges(days: readonly SeriesDay[]): Decimal[] {
  return days.map((d, i) =>
    d.value
      .minus(days[i - 1]?.value ?? ZERO)
      .minus(d.deposits)
      .plus(d.withdrawals)
      .plus(d.income),
  );
}

/**
 * Daily returns, deposits at the start of the day, withdrawals and income at the end. Income of a
 * day with nothing invested is credited to the last earlier day that had something.
 */
export function dailyReturns(
  days: readonly SeriesDay[],
  changes: readonly Decimal[] = dailyChanges(days),
): Decimal[] {
  const out: Decimal[] = [];
  let credited = -1;
  let creditedBase = ZERO;
  for (const [i, d] of days.entries()) {
    const base = (days[i - 1]?.value ?? ZERO).plus(d.deposits);
    if (!base.isZero()) {
      const change = changes[i] as Decimal;
      out.push(change.isZero() ? ZERO : change.div(base));
      credited = i;
      creditedBase = base;
      continue;
    }
    out.push(ZERO);
    if (!d.income.isZero() && credited >= 0) {
      out[credited] = (out[credited] as Decimal).plus(d.income.div(creditedBase));
    }
  }
  return out;
}

export type HorizonKind = "1d" | "1w" | "1m" | "ytd" | "1y" | "max";

/** The day whose closing value is the starting point, before clamping to the first movement. */
export function horizonStart(kind: HorizonKind, today: string, session: string): string | null {
  switch (kind) {
    case "1d":
      return dateOf(dayNumber(session) - 1);
    case "1w":
      return dateOf(dayNumber(today) - 7);
    case "1m":
      return monthsBefore(today, 1);
    case "ytd":
      return `${Number(today.slice(0, 4)) - 1}-12-31`;
    case "1y":
      return monthsBefore(today, 12);
    case "max":
      return null;
  }
}

export type BarUnit = "day" | "week" | "month";

/** Change over the days from `from` to `to`, both included. */
export interface ChangeBar {
  readonly from: string;
  readonly to: string;
  readonly change: DecimalString;
}

export interface PerformancePoint {
  readonly date: string;
  readonly value: DecimalString;
  /** Cumulative TWR from the start of the horizon, as a fraction. */
  readonly twr: DecimalString;
  readonly staleSince: string | null;
  /** N_d: net deposits since the first movement (domain.md "Total gain and simple return"). */
  readonly deposited: DecimalString;
  /**
   * G_d − G_s: total gain of the horizon, EUR (domain.md "Gain over a horizon"). Like the five
   * fields after it, it is the figure since the first movement when the horizon starts before it.
   */
  readonly gain: DecimalString;
  /** V_s + N_d − N_s: the starting value plus the net deposits of the horizon. */
  readonly gainBase: DecimalString;
  /** gain / gainBase; null when the base is 0 or less. */
  readonly simple: DecimalString | null;
  /** K′_d: the cost of what is held, what was held at the start counted at its value then. */
  readonly cost: DecimalString;
  /** V_d − K′_d: gain/loss on cost of the horizon, EUR. */
  readonly onCost: DecimalString;
  /** (V_d − K′_d) / K′_d; null when K′_d is 0. */
  readonly onCostPercent: DecimalString | null;
  /** W_d / max W − 1 over the horizon, on the TWR: 0 or negative. */
  readonly drawdown: DecimalString;
}

export interface Performance {
  /** s: the day whose closing value is the starting point. */
  readonly start: string;
  readonly end: string;
  readonly startValue: DecimalString;
  /** Starting value plus the deposits of the horizon: the capital a one-day return is made on. */
  readonly base: DecimalString;
  readonly endValue: DecimalString;
  /** Change net of deposits over the horizon, EUR. */
  readonly change: DecimalString;
  readonly twr: DecimalString;
  /**
   * Simple return of the horizon: its total gain, which is `change`, over the starting value plus
   * its net deposits (domain.md "Gain over a horizon"); null when that base is 0 or less. The
   * `simple` of the last point.
   */
  readonly simple: DecimalString | null;
  /** Annualised; null below 365 days or when it does not exist. */
  readonly xirr: DecimalString | null;
  /** From `start` to `end`; from the first movement when the horizon starts before it. */
  readonly points: readonly PerformancePoint[];
  readonly barUnit: BarUnit;
  readonly bars: readonly ChangeBar[];
}

const MIN_XIRR_DAYS = 365;

/**
 * Every number of the horizon (start, end]. `start` null or before the first movement means from
 * the first movement. Null when the series has no day in the horizon.
 */
export function performance(
  days: readonly SeriesDay[],
  start: string | null,
  end: string,
  /** The positions the series is made of, for the points and the bars; null: the numbers alone. */
  positions: readonly SeriesPosition[] | null,
): Performance | null {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  const beforeFirst = dateOf(dayNumber(first.date) - 1);
  const s = start === null || start < beforeFirst ? beforeFirst : start;
  const e = end > last.date ? last.date : end;
  if (e <= s) return null;

  const offset = dayNumber(first.date);
  /** Index of s in the series; −1 when the horizon starts before the first movement. */
  const is = dayNumber(s) - offset;
  const ie = dayNumber(e) - offset;
  const changes = dailyChanges(days);
  const returns = dailyReturns(days, changes);

  let change = ZERO;
  let deposits = ZERO;
  let growth = ONE;
  let peak = ONE;
  const detail = positions !== null;
  // N and C from the first movement, whatever the horizon.
  let netDeposits = ZERO;
  let income = ZERO;
  const accrue = (d: SeriesDay) => {
    netDeposits = netDeposits.plus(d.deposits).minus(d.withdrawals);
    income = income.plus(d.income);
  };
  for (let i = 0; i <= is; i++) accrue(days[i] as SeriesDay);
  // V_s, N_s and G_s: all 0 when the horizon starts before the first movement.
  const startValue = is >= 0 ? (days[is] as SeriesDay).value : ZERO;
  const startDeposits = netDeposits;
  const startGain = startValue.minus(netDeposits).plus(income);
  // From the first movement K′ is K itself.
  const rebased = positions !== null && is >= 0 ? rebasedCost(positions, s, e) : null;
  const points: PerformancePoint[] = [];
  const point = (i: number) => {
    if (!detail) return;
    const d = days[i] as SeriesDay;
    const gain = d.value.minus(netDeposits).plus(income).minus(startGain);
    const base = startValue.plus(netDeposits).minus(startDeposits);
    const cost = rebased ? (rebased[i - is] as Decimal) : d.cost;
    const onCost = d.value.minus(cost);
    points.push({
      date: d.date,
      value: toDecimalString(d.value),
      twr: toDecimalString(growth.minus(ONE)),
      staleSince: d.staleSince,
      deposited: toDecimalString(netDeposits),
      gain: toDecimalString(gain),
      gainBase: toDecimalString(base),
      simple: base.greaterThan(ZERO) ? toDecimalString(gain.div(base)) : null,
      cost: toDecimalString(cost),
      onCost: toDecimalString(onCost),
      onCostPercent: cost.isZero() ? null : toDecimalString(onCost.div(cost)),
      drawdown: toDecimalString(growth.div(peak).minus(ONE)),
    });
  };
  if (is >= 0) point(is);
  for (let i = is + 1; i <= ie; i++) {
    const d = days[i] as SeriesDay;
    change = change.plus(changes[i] as Decimal);
    deposits = deposits.plus(d.deposits);
    accrue(d);
    const r = returns[i] as Decimal;
    if (!r.isZero()) growth = growth.times(ONE.plus(r));
    if (growth.greaterThan(peak)) peak = growth;
    point(i);
  }

  const endValue = (days[ie] as SeriesDay).value;
  // G_e − G_s over V_s + N_e − N_s, as in the last point.
  const gain = endValue.minus(netDeposits).plus(income).minus(startGain);
  const gainBase = startValue.plus(netDeposits).minus(startDeposits);
  const barUnit = barUnitFor(ie - is);
  const flows = [
    { date: s, amount: toDecimalString(startValue.negated()) },
    ...days.slice(is + 1, ie + 1).map((d) => ({
      date: d.date,
      amount: toDecimalString(d.withdrawals.plus(d.income).minus(d.deposits)),
    })),
  ].filter((f) => f.amount !== "0");
  // Counted from the first money actually at work in the horizon.
  const length = dayNumber(e) - dayNumber(flows[0]?.date ?? e);
  return {
    start: s,
    end: e,
    startValue: toDecimalString(startValue),
    base: toDecimalString(startValue.plus(deposits)),
    endValue: toDecimalString(endValue),
    change: toDecimalString(change),
    twr: toDecimalString(growth.minus(ONE)),
    simple: gainBase.greaterThan(ZERO) ? toDecimalString(gain.div(gainBase)) : null,
    xirr:
      length >= MIN_XIRR_DAYS
        ? xirr([...flows, { date: e, amount: toDecimalString(endValue) }])
        : null,
    points,
    barUnit,
    bars: detail ? changeBars(days, changes, is + 1, ie, barUnit) : [],
  };
}

/** Days up to 31 days, weeks up to 124, months beyond. */
export function barUnitFor(length: number): BarUnit {
  if (length <= 31) return "day";
  return length <= 124 ? "week" : "month";
}

/** Calendar days, weeks (Monday to Sunday) or months, the first and last cut to [from, to]. */
function changeBars(
  days: readonly SeriesDay[],
  changes: readonly Decimal[],
  from: number,
  to: number,
  unit: BarUnit,
): ChangeBar[] {
  const out: ChangeBar[] = [];
  let begin = from;
  let sum = ZERO;
  for (let i = from; i <= to; i++) {
    sum = sum.plus(changes[i] as Decimal);
    const date = (days[i] as SeriesDay).date;
    const next = days[i + 1]?.date;
    const closes =
      i === to ||
      unit === "day" ||
      (unit === "week" && weekdayOf(dayNumber(date)) === 6) ||
      (unit === "month" && next !== undefined && next.slice(0, 7) !== date.slice(0, 7));
    if (!closes) continue;
    out.push({ from: (days[begin] as SeriesDay).date, to: date, change: toDecimalString(sum) });
    begin = i + 1;
    sum = ZERO;
  }
  return out;
}

export interface CashFlow {
  readonly date: string;
  /** Negative: money put in; positive: money taken out. */
  readonly amount: DecimalString;
}

/** 34 digits are far beyond the 1e-10 tolerance and much faster than the engine's 50. */
const Solver = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

/**
 * The r that solves Σ CF_i / (1 + r)^(days_i / 365) = 0; null when there is none. Solved for the
 * discount of one day, q = (1 + r)^(−1/365), so only integer powers are needed. With several
 * solutions (flows that change sign more than once) the one closest to 0% is returned.
 */
export function xirr(flows: readonly CashFlow[]): DecimalString | null {
  const byDay = new Map<number, Decimal>();
  for (const f of flows) {
    const day = dayNumber(f.date);
    byDay.set(day, (byDay.get(day) ?? new Solver(0)).plus(f.amount));
  }
  const list = [...byDay]
    .filter(([, amount]) => !amount.isZero())
    .sort((a, b) => a[0] - b[0])
    .map(([day, amount]) => ({ day, amount }));
  if (!list.some((f) => f.amount.isNegative()) || !list.some((f) => f.amount.isPositive())) {
    return null;
  }
  const gaps = list.map((f, i) => (i === 0 ? 0 : f.day - (list[i - 1]?.day ?? 0)));

  /** Net present value and its derivative with respect to q (Horner over the day gaps). */
  const evaluate = (q: Decimal) => {
    const powers = new Map<number, Decimal>();
    const power = (n: number) => {
      const known = powers.get(n);
      if (known) return known;
      const p = q.pow(n);
      powers.set(n, p);
      return p;
    };
    let value: Decimal = new Solver(0);
    let slope: Decimal = new Solver(0);
    for (let i = list.length - 1; i >= 0; i--) {
      const gap = gaps[i + 1];
      if (gap !== undefined) {
        const p = power(gap);
        slope = slope.times(p).plus(value.times(gap).times(power(gap - 1)));
        value = value.times(p);
      }
      value = value.plus((list[i] as { amount: Decimal }).amount);
    }
    return { value, slope };
  };
  const rateOf = (q: Decimal) => toDecimalString(dec("1").div(q.pow(365).toFixed()).minus(1));

  const one = new Solver(1);
  const atOne = evaluate(one).value;
  if (atOne.isZero()) return "0";
  const bracket = findBracket((q) => evaluate(q).value, one, atOne);
  if (!bracket) return null;

  // Newton, kept inside the bracket by bisection.
  let { low, high, lowValue } = bracket;
  let q = low.plus(high).div(2);
  const tolerance = new Solver("1e-20");
  for (let i = 0; i < 300; i++) {
    const { value, slope } = evaluate(q);
    if (value.isZero()) break;
    if (value.isNegative() === lowValue.isNegative()) {
      low = q;
      lowValue = value;
    } else {
      high = q;
    }
    const newton = slope.isZero() ? null : q.minus(value.div(slope));
    const inside = newton?.greaterThan(low) && newton.lessThan(high);
    const next = inside && newton ? newton : low.plus(high).div(2);
    if (next.minus(q).abs().lessThan(tolerance)) {
      q = next;
      break;
    }
    q = next;
  }
  return rateOf(q);
}

/** The closest sign change around q = 1 (0%), widening on both sides. */
function findBracket(
  f: (q: Decimal) => Decimal,
  one: Decimal,
  atOne: Decimal,
): { low: Decimal; high: Decimal; lowValue: Decimal } | null {
  let width = new Solver("0.00001");
  let below = { q: one, value: atOne };
  let above = { q: one, value: atOne };
  // Up to q = 1 ± 0.1, i.e. yearly rates from −100% to beyond any meaningful figure.
  while (width.lessThan("0.1")) {
    const lowQ = one.minus(width);
    const low = { q: lowQ, value: f(lowQ) };
    if (low.value.isNegative() !== below.value.isNegative()) {
      return { low: low.q, high: below.q, lowValue: low.value };
    }
    const highQ = one.plus(width);
    const high = { q: highQ, value: f(highQ) };
    if (high.value.isNegative() !== above.value.isNegative()) {
      return { low: above.q, high: high.q, lowValue: above.value };
    }
    below = low;
    above = high;
    width = width.times("1.6");
  }
  return null;
}
