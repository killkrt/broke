import type { Decimal } from "decimal.js";
import { dateOf, dayNumber, monthsBefore, weekdayOf } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import {
  type AssetMovement,
  type AssetType,
  computePosition,
  isIncome,
  type TaxPayment,
} from "./position.ts";
import { dailyReturns, performance } from "./returns.ts";
import type { SeriesDay } from "./series.ts";

/**
 * Calculation engine: the Statistiche page (docs/domain.md, "Statistics"). Everything comes from
 * valuation series, their daily returns and the movements. No I/O.
 */

const ZERO = dec("0");
const ONE = dec("1");
const S = toDecimalString;

/** One asset in one portfolio, with its own valuation series (to the same day as the whole one). */
export interface StatisticsPosition {
  /** The security: positions with the same key are one security (the Total). */
  readonly security: string;
  readonly type: AssetType;
  readonly movements: readonly AssetMovement[];
  readonly days: readonly SeriesDay[];
}

export interface PeriodReturn<K> {
  readonly period: K;
  readonly return: DecimalString;
}

export interface Drawdown {
  /** Negative fraction. */
  readonly depth: DecimalString;
  readonly peak: string;
  readonly trough: string;
  readonly recovery: string | null;
}

export interface DatedReturn {
  readonly date: string;
  readonly return: DecimalString;
}

export interface GainBreakdown {
  /** ΔU + R + F. */
  readonly prices: DecimalString;
  /** −F. */
  readonly fees: DecimalString;
  /** I + W. */
  readonly incomeGross: DecimalString;
  /** −(W + T). */
  readonly taxes: DecimalString;
  /** ΔU + R + I − T. */
  readonly net: DecimalString;
  readonly realised: DecimalString;
  readonly latent: DecimalString;
}

export interface SecurityStatistics {
  readonly security: string;
  readonly contribution: DecimalString;
  readonly twr: DecimalString;
  /** Null below 365 days or when it does not exist. */
  readonly xirr: DecimalString | null;
  readonly daysHeld: number;
  readonly value: DecimalString;
}

export interface Concentration {
  readonly count: number;
  readonly top1: DecimalString;
  readonly top5: DecimalString;
  readonly top10: DecimalString;
  readonly effective: DecimalString;
}

export interface FlowBar {
  readonly from: string;
  readonly to: string;
  readonly deposits: DecimalString;
  readonly withdrawals: DecimalString;
  readonly income: DecimalString;
  readonly net: DecimalString;
}

/** Risk and return (domain.md "Risk and return"); every figure is null when it has no value. */
export interface RiskFigures {
  /** Mean of the risk-free rate over the calendar days of the horizon, percent per year. */
  readonly riskFreeMean: DecimalString | null;
  readonly sharpe: DecimalString | null;
  readonly sortino: DecimalString | null;
  /** Market days counted on which the benchmark has a return. */
  readonly benchmarkDays: number;
  readonly beta: DecimalString | null;
  readonly correlation: DecimalString | null;
}

export interface RollingPoint {
  readonly date: string;
  /** Return of the twelve months ending on the day. */
  readonly return: DecimalString;
  readonly benchmark: DecimalString | null;
}

/** A rate published on a day, percent per year (the ECB's €STR). */
export interface PublishedRate {
  readonly date: string;
  readonly rate: DecimalString;
}

/** The benchmark's line over the whole series: cumulative return, null where it has no value. */
export interface BenchmarkLine {
  /** On the day before the first day of the series. */
  readonly before: DecimalString | null;
  /** One per day of the series. */
  readonly values: readonly (DecimalString | null)[];
}

export interface Statistics {
  readonly start: string;
  readonly end: string;
  readonly drawdown: {
    readonly max: Drawdown | null;
    readonly current: DecimalString;
    readonly points: readonly { readonly date: string; readonly drawdown: DecimalString }[];
  };
  readonly marketDays: number;
  readonly volatility: DecimalString | null;
  readonly bestDay: DatedReturn | null;
  readonly worstDay: DatedReturn | null;
  readonly bestMonth: PeriodReturn<string> | null;
  readonly worstMonth: PeriodReturn<string> | null;
  readonly positiveMonths: { readonly positive: number; readonly total: number };
  /** 14 bins: below −3%, 12 of 0.5% each, 3% and above. */
  readonly distribution: readonly number[];
  readonly risk: RiskFigures;
  /** Rolling twelve-month return, one point per day of the horizon that has a year behind it. */
  readonly rolling: readonly RollingPoint[];
  readonly gain: GainBreakdown;
  /** F / Σ B of the horizon; null without deposits. */
  readonly feeShare: DecimalString | null;
  /** Highest contribution first. */
  readonly securities: readonly SecurityStatistics[];
  readonly concentration: Concentration | null;
  readonly deposits: {
    readonly points: readonly {
      readonly date: string;
      readonly value: DecimalString;
      readonly netDeposits: DecimalString;
    }[];
    readonly unit: "month" | "year";
    readonly bars: readonly FlowBar[];
  };
  readonly counts: {
    readonly buys: number;
    readonly sells: number;
    readonly income: number;
    readonly held: number;
    readonly firstMovement: string;
  };
}

/** Returns of every calendar month and year of the series (domain.md "Returns by month and year"). */
export function periodReturns(days: readonly SeriesDay[]): {
  months: PeriodReturn<string>[];
  years: PeriodReturn<number>[];
} {
  const returns = dailyReturns(days);
  const months = new Map<string, Decimal>();
  const years = new Map<number, Decimal>();
  for (const [i, d] of days.entries()) {
    const factor = ONE.plus(returns[i] as Decimal);
    const month = d.date.slice(0, 7);
    const year = Number(d.date.slice(0, 4));
    const m = months.get(month) ?? ONE;
    const y = years.get(year) ?? ONE;
    months.set(month, factor.eq(ONE) ? m : m.times(factor));
    years.set(year, factor.eq(ONE) ? y : y.times(factor));
  }
  return {
    months: [...months].map(([period, g]) => ({ period, return: S(g.minus(ONE)) })),
    years: [...years].map(([period, g]) => ({ period, return: S(g.minus(ONE)) })),
  };
}

/**
 * The benchmark's return per calendar year from its line over the whole series (cumulative from 0,
 * null before it starts): `(1 + b_end(Y)) / (1 + b_end(Y−1)) − 1`.
 */
export function benchmarkYears(
  dates: readonly string[],
  line: readonly (DecimalString | null)[],
): { year: number; return: DecimalString | null }[] {
  const lastOf = new Map<number, DecimalString | null>();
  for (const [i, date] of dates.entries()) lastOf.set(Number(date.slice(0, 4)), line[i] ?? null);
  let previous = ZERO;
  return [...lastOf].map(([year, last]) => {
    if (last === null) return { year, return: null };
    const out = ONE.plus(dec(last)).div(ONE.plus(previous)).minus(ONE);
    previous = dec(last);
    return { year, return: S(out) };
  });
}

/** The value of a position's series on `date`: 0 before its first day. */
function valueOn(days: readonly SeriesDay[], date: string): Decimal {
  const first = days[0];
  if (!first || date < first.date) return ZERO;
  return days[dayNumber(date) - dayNumber(first.date)]?.value ?? ZERO;
}

const MIN_VOLATILITY_DAYS = 20;
const TRADING_DAYS = dec("252");
/** The risk-free rate is quoted actual/360, in percent. */
const DAY_COUNT = dec("36000");
const BIN_LOW = dec("-0.03");
const BIN_WIDTH = dec("0.005");
const BINS = 14;
/** Monthly bars up to this many days, yearly beyond. */
const MONTHLY_UP_TO = 1096;

/**
 * Every statistic of the horizon (start, end] (start null: from the first movement), as in
 * domain.md "Statistics". Null when the series has no day in the horizon.
 */
export function statistics(input: {
  readonly days: readonly SeriesDay[];
  readonly positions: readonly StatisticsPosition[];
  readonly taxes: readonly TaxPayment[];
  readonly start: string | null;
  readonly end: string;
  /** Published risk-free rates, oldest first; none: no Sharpe and no Sortino. */
  readonly riskFree?: readonly PublishedRate[];
  readonly benchmark?: BenchmarkLine | null;
}): Statistics | null {
  const { days } = input;
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  const beforeFirst = dateOf(dayNumber(first.date) - 1);
  const s = input.start === null || input.start < beforeFirst ? beforeFirst : input.start;
  // biome-ignore lint/complexity/useMathMinMax: dates, not numbers.
  const e = input.end > last.date ? last.date : input.end;
  if (e <= s) return null;
  const offset = dayNumber(first.date);
  const is = dayNumber(s) - offset;
  const ie = dayNumber(e) - offset;
  const inside = (date: string) => date > s && date <= e;
  const returns = dailyReturns(days);
  const day = (i: number) => days[i] as SeriesDay;

  // Drawdown on the TWR.
  let wealth = ONE;
  let peak = ONE;
  let peakDate = s;
  let deepest = ZERO;
  let max: {
    depth: Decimal;
    peak: string;
    trough: string;
    level: Decimal;
    recovery: string | null;
  } | null = null;
  const ddPoints: { date: string; drawdown: DecimalString }[] = [];
  // From 0 on s, also when s is the day before the first movement (domain.md "Drawdown").
  ddPoints.push({ date: s, drawdown: "0" });
  let current = ZERO;
  for (let i = is + 1; i <= ie; i++) {
    const date = day(i).date;
    const r = returns[i] as Decimal;
    if (!r.isZero()) wealth = wealth.times(ONE.plus(r));
    if (wealth.greaterThan(peak)) {
      peak = wealth;
      peakDate = date;
    }
    current = wealth.div(peak).minus(ONE);
    ddPoints.push({ date, drawdown: S(current) });
    if (current.lessThan(deepest)) {
      deepest = current;
      max = { depth: current, peak: peakDate, trough: date, level: peak, recovery: null };
    } else if (max && max.recovery === null && wealth.greaterThanOrEqualTo(max.level)) {
      max.recovery = date;
    }
  }

  // Market days: each weekday with the weekend before it; a weekend at the end joins the last one.
  interface MarketDay {
    date: string;
    growth: Decimal;
    invested: boolean;
    /** Indexes of its first and last calendar day in the series. */
    from: number;
    to: number;
  }
  const market: MarketDay[] = [];
  let pending: MarketDay | null = null;
  const months = new Map<string, { growth: Decimal; counted: boolean }>();
  for (let i = is + 1; i <= ie; i++) {
    const d = day(i);
    const factor = ONE.plus(returns[i] as Decimal);
    const invested = !(days[i - 1]?.value ?? ZERO).plus(d.deposits).isZero();
    const month = d.date.slice(0, 7);
    const m = months.get(month) ?? { growth: ONE, counted: false };
    const flat = factor.eq(ONE);
    if (!flat) m.growth = m.growth.times(factor);
    months.set(month, m);
    pending = pending
      ? {
          date: pending.date,
          growth: flat ? pending.growth : pending.growth.times(factor),
          invested: pending.invested || invested,
          from: pending.from,
          to: i,
        }
      : { date: d.date, growth: factor, invested, from: i, to: i };
    if (weekdayOf(dayNumber(d.date)) <= 4) {
      market.push({ ...pending, date: d.date });
      pending = null;
    }
  }
  if (pending) {
    const lastDay = market.at(-1);
    if (lastDay) {
      lastDay.growth = lastDay.growth.times(pending.growth);
      lastDay.invested ||= pending.invested;
      lastDay.to = pending.to;
    } else {
      market.push(pending);
    }
  }
  const counted = market.filter((m) => m.invested);
  for (const m of counted) {
    const month = months.get(m.date.slice(0, 7));
    if (month) month.counted = true;
  }
  const dayReturns = counted.map((m) => ({ date: m.date, value: m.growth.minus(ONE) }));

  let volatility: DecimalString | null = null;
  if (dayReturns.length >= MIN_VOLATILITY_DAYS) {
    const n = dayReturns.length;
    const mean = dayReturns.reduce((a, r) => a.plus(r.value), ZERO).div(n);
    const variance = dayReturns
      .reduce((a, r) => a.plus(r.value.minus(mean).pow(2)), ZERO)
      .div(n - 1);
    volatility = S(variance.sqrt().times(TRADING_DAYS.sqrt()));
  }
  const extreme = <T extends { value: Decimal }>(
    list: readonly T[],
    better: (a: Decimal, b: Decimal) => boolean,
  ) =>
    list.reduce<T | null>(
      (best, x) => (best === null || better(x.value, best.value) ? x : best),
      null,
    );
  const bestDay = extreme(dayReturns, (a, b) => a.greaterThan(b));
  const worstDay = extreme(dayReturns, (a, b) => a.lessThan(b));
  const monthList = [...months]
    .filter(([, m]) => m.counted)
    .map(([period, m]) => ({ period, value: m.growth.minus(ONE) }));
  const bestMonth = extreme(monthList, (a, b) => a.greaterThan(b));
  const worstMonth = extreme(monthList, (a, b) => a.lessThan(b));

  const risk = riskFigures({
    counted,
    dates: days.map((d) => d.date),
    is,
    ie,
    riskFree: input.riskFree ?? [],
    benchmark: input.benchmark ?? null,
  });
  const rolling = rollingReturns(days, returns, is, ie, input.benchmark ?? null);

  const distribution = Array.from({ length: BINS }, () => 0);
  for (const r of dayReturns) {
    const k = r.value.lessThan(BIN_LOW)
      ? 0
      : Math.min(BINS - 1, r.value.minus(BIN_LOW).div(BIN_WIDTH).floor().toNumber() + 1);
    distribution[k] = (distribution[k] ?? 0) + 1;
  }

  // Where the gain comes from, position by position.
  let latent = ZERO;
  let realised = ZERO;
  let fees = ZERO;
  let income = ZERO;
  let withheld = ZERO;
  const counts = { buys: 0, sells: 0, income: 0 };
  for (const p of input.positions) {
    const at = (date: string) =>
      computePosition(
        p.type,
        p.movements.filter((m) => m.date <= date),
      ).state;
    const before = at(s);
    const after = at(e);
    latent = latent
      .plus(valueOn(p.days, e).minus(dec(after.totalCost)))
      .minus(valueOn(p.days, s).minus(dec(before.totalCost)));
    realised = realised.plus(dec(after.realisedGain)).minus(dec(before.realisedGain));
    for (const d of p.days) if (inside(d.date)) income = income.plus(d.income);
    for (const m of p.movements) {
      if (!inside(m.date)) continue;
      if (m.type === "buy" || m.type === "sell" || m.type === "redemption") {
        fees = fees.plus(dec(m.fees));
        if (m.type === "buy") counts.buys++;
        else counts.sells++;
      } else if (isIncome(m)) {
        withheld = withheld.plus(dec(m.taxWithheld).div(dec(m.fxRate)));
        counts.income++;
      }
    }
  }
  const taxes = input.taxes
    .filter((t) => inside(t.date))
    .reduce((a, t) => a.plus(dec(t.amount)), ZERO);
  let deposits = ZERO;
  for (let i = is + 1; i <= ie; i++) deposits = deposits.plus(day(i).deposits);

  // Securities: positions of the same asset as one series.
  const bySecurity = new Map<string, SeriesDay[][]>();
  for (const p of input.positions) {
    bySecurity.set(p.security, [...(bySecurity.get(p.security) ?? []), [...p.days]]);
  }
  const securities: SecurityStatistics[] = [];
  const values: Decimal[] = [];
  for (const [security, list] of bySecurity) {
    const own = combineSeries(list);
    const value = valueOn(own, e);
    if (value.greaterThan(ZERO)) values.push(value);
    const active = own.filter(
      (d) =>
        inside(d.date) &&
        !(d.value.isZero() && d.deposits.isZero() && d.withdrawals.isZero() && d.income.isZero()),
    );
    if (active.length === 0) continue;
    const perf = performance(own, s, e, false);
    if (!perf) continue;
    securities.push({
      security,
      contribution: perf.change,
      twr: perf.twr,
      xirr: perf.xirr,
      daysHeld: own.filter((d) => inside(d.date) && !d.value.isZero()).length,
      value: S(value),
    });
  }
  securities.sort((a, b) => dec(b.contribution).comparedTo(dec(a.contribution)));

  return {
    start: s,
    end: e,
    drawdown: {
      max: max && {
        depth: S(max.depth),
        peak: max.peak,
        trough: max.trough,
        recovery: max.recovery,
      },
      current: S(current),
      points: ddPoints,
    },
    marketDays: dayReturns.length,
    volatility,
    bestDay: bestDay && { date: bestDay.date, return: S(bestDay.value) },
    worstDay: worstDay && { date: worstDay.date, return: S(worstDay.value) },
    bestMonth: bestMonth && { period: bestMonth.period, return: S(bestMonth.value) },
    worstMonth: worstMonth && { period: worstMonth.period, return: S(worstMonth.value) },
    positiveMonths: {
      positive: monthList.filter((m) => m.value.greaterThan(ZERO)).length,
      total: monthList.length,
    },
    distribution,
    risk,
    rolling,
    gain: {
      prices: S(latent.plus(realised).plus(fees)),
      fees: S(fees.negated()),
      incomeGross: S(income.plus(withheld)),
      taxes: S(withheld.plus(taxes).negated()),
      net: S(latent.plus(realised).plus(income).minus(taxes)),
      realised: S(realised),
      latent: S(latent),
    },
    feeShare: deposits.isZero() ? null : S(fees.div(deposits)),
    securities,
    concentration: concentration(values),
    deposits: flows(days, is, ie, dayNumber(e) - dayNumber(s)),
    counts: { ...counts, held: values.length, firstMovement: first.date },
  };
}

const mean = (list: readonly Decimal[]) => list.reduce((a, x) => a.plus(x), ZERO).div(list.length);

/** Sample covariance (divided by n − 1) of two lists of the same length. */
function covariance(a: readonly Decimal[], b: readonly Decimal[]): Decimal {
  const ma = mean(a);
  const mb = mean(b);
  let sum = ZERO;
  for (const [i, x] of a.entries()) sum = sum.plus(x.minus(ma).times((b[i] as Decimal).minus(mb)));
  return sum.div(a.length - 1);
}

/** 1 + the benchmark's line on the day of index `i` of the series; -1 is the day before it. */
function benchmarkGrowth(line: BenchmarkLine | null, i: number): Decimal | null {
  const v = line === null ? null : i < 0 ? line.before : (line.values[i] ?? null);
  return v === null ? null : ONE.plus(dec(v));
}

/** domain.md "Risk and return", on the market days counted of the horizon (is, ie]. */
function riskFigures(input: {
  readonly counted: readonly { growth: Decimal; from: number; to: number }[];
  readonly dates: readonly string[];
  readonly is: number;
  readonly ie: number;
  readonly riskFree: readonly PublishedRate[];
  readonly benchmark: BenchmarkLine | null;
}): RiskFigures {
  const { counted, dates, is, ie, riskFree } = input;
  const enough = counted.length >= MIN_VOLATILITY_DAYS;
  const returns = counted.map((m) => m.growth.minus(ONE));

  // ε of each calendar day of the horizon: the last published on or before it, else the first.
  let riskFreeMean: DecimalString | null = null;
  let sharpe: DecimalString | null = null;
  let sortino: DecimalString | null = null;
  if (riskFree.length > 0) {
    const rateOf = new Map<number, Decimal>();
    let k = -1;
    let sum = ZERO;
    for (let i = is + 1; i <= ie; i++) {
      const date = dates[i] as string;
      while (k + 1 < riskFree.length && (riskFree[k + 1] as PublishedRate).date <= date) k++;
      const rate = dec((riskFree[Math.max(k, 0)] as PublishedRate).rate);
      rateOf.set(i, rate);
      sum = sum.plus(rate);
    }
    if (ie > is) riskFreeMean = S(sum.div(ie - is));
    if (enough) {
      const excess = counted.map((m, j) => {
        let f = ZERO;
        for (let i = m.from; i <= m.to; i++) f = f.plus(rateOf.get(i) ?? ZERO);
        return (returns[j] as Decimal).minus(f.div(DAY_COUNT));
      });
      const average = mean(excess);
      const deviation = covariance(excess, excess).sqrt();
      if (!deviation.isZero()) sharpe = S(average.div(deviation).times(TRADING_DAYS.sqrt()));
      const downside = excess
        .reduce((a, x) => (x.isNegative() ? a.plus(x.pow(2)) : a), ZERO)
        .div(excess.length)
        .sqrt();
      if (!downside.isZero()) sortino = S(average.times(TRADING_DAYS.sqrt()).div(downside));
    }
  }

  // Against the benchmark: the market days counted on which its line has both ends.
  const own: Decimal[] = [];
  const bench: Decimal[] = [];
  for (const [j, m] of counted.entries()) {
    const start = benchmarkGrowth(input.benchmark, m.from - 1);
    const end = benchmarkGrowth(input.benchmark, m.to);
    if (start === null || end === null || start.isZero()) continue;
    own.push(returns[j] as Decimal);
    bench.push(end.div(start).minus(ONE));
  }
  let beta: DecimalString | null = null;
  let correlation: DecimalString | null = null;
  if (own.length >= MIN_VOLATILITY_DAYS) {
    const variance = covariance(bench, bench);
    const ownVariance = covariance(own, own);
    if (!variance.isZero() && !ownVariance.isZero()) {
      const cov = covariance(own, bench);
      beta = S(cov.div(variance));
      correlation = S(cov.div(ownVariance.sqrt().times(variance.sqrt())));
    }
  }
  return { riskFreeMean, sharpe, sortino, benchmarkDays: own.length, beta, correlation };
}

/** domain.md "Rolling return": the twelve months ending on each day of the horizon (is, ie]. */
function rollingReturns(
  days: readonly SeriesDay[],
  returns: readonly Decimal[],
  is: number,
  ie: number,
  benchmark: BenchmarkLine | null,
): RollingPoint[] {
  const first = days[0];
  if (!first) return [];
  const offset = dayNumber(first.date);
  // Wealth index of the whole series; the day before the first is 1.
  const wealth: Decimal[] = [];
  let w = ONE;
  for (const r of returns) {
    if (!r.isZero()) w = w.times(ONE.plus(r));
    wealth.push(w);
  }
  const out: RollingPoint[] = [];
  for (let i = Math.max(is + 1, 0); i <= ie; i++) {
    const date = (days[i] as SeriesDay).date;
    const j = dayNumber(monthsBefore(date, 12)) - offset;
    if (j < -1) continue;
    const base = j < 0 ? ONE : (wealth[j] as Decimal);
    if (base.isZero()) continue;
    const from = benchmarkGrowth(benchmark, j);
    const to = benchmarkGrowth(benchmark, i);
    out.push({
      date,
      return: S((wealth[i] as Decimal).div(base).minus(ONE)),
      benchmark: from === null || to === null || from.isZero() ? null : S(to.div(from).minus(ONE)),
    });
  }
  return out;
}

/** Day by day sum of series that all end on the same day. */
export function combineSeries(list: readonly (readonly SeriesDay[])[]): SeriesDay[] {
  if (list.length === 1) return [...(list[0] ?? [])];
  const byDate = new Map<string, SeriesDay>();
  for (const days of list) {
    for (const d of days) {
      const known = byDate.get(d.date);
      byDate.set(
        d.date,
        known
          ? {
              date: d.date,
              value: known.value.plus(d.value),
              deposits: known.deposits.plus(d.deposits),
              withdrawals: known.withdrawals.plus(d.withdrawals),
              income: known.income.plus(d.income),
              cost: known.cost.plus(d.cost),
              staleSince: null,
            }
          : d,
      );
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function concentration(values: readonly Decimal[]): Concentration | null {
  const total = values.reduce((a, v) => a.plus(v), ZERO);
  if (total.isZero()) return null;
  const weights = values.map((v) => v.div(total)).sort((a, b) => b.comparedTo(a));
  const top = (k: number) => S(weights.slice(0, k).reduce((a, w) => a.plus(w), ZERO));
  return {
    count: weights.length,
    top1: top(1),
    top5: top(5),
    top10: top(10),
    effective: S(ONE.div(weights.reduce((a, w) => a.plus(w.pow(2)), ZERO))),
  };
}

/** Value and cumulative net deposits per day; flows per month (or year beyond about 3 years). */
function flows(days: readonly SeriesDay[], is: number, ie: number, length: number) {
  const unit: "month" | "year" = length <= MONTHLY_UP_TO ? "month" : "year";
  const points: { date: string; value: DecimalString; netDeposits: DecimalString }[] = [];
  let net = ZERO;
  for (let i = 0; i <= ie; i++) {
    const d = days[i] as SeriesDay;
    net = net.plus(d.deposits).minus(d.withdrawals);
    if (i >= is) points.push({ date: d.date, value: S(d.value), netDeposits: S(net) });
  }
  const keyOf = (date: string) => date.slice(0, unit === "month" ? 7 : 4);
  const groups: { from: string; to: string; b: Decimal; s: Decimal; i: Decimal }[] = [];
  for (let i = is + 1; i <= ie; i++) {
    const d = days[i] as SeriesDay;
    let g = groups.at(-1);
    if (!g || keyOf(g.from) !== keyOf(d.date)) {
      g = { from: d.date, to: d.date, b: ZERO, s: ZERO, i: ZERO };
      groups.push(g);
    }
    g.to = d.date;
    g.b = g.b.plus(d.deposits);
    g.s = g.s.plus(d.withdrawals);
    g.i = g.i.plus(d.income);
  }
  const bars: FlowBar[] = groups.map((g) => ({
    from: g.from,
    to: g.to,
    deposits: S(g.b),
    withdrawals: S(g.s),
    income: S(g.i),
    net: S(g.b.minus(g.s)),
  }));
  return { points, unit, bars };
}
