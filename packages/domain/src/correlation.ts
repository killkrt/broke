import type { Decimal } from "decimal.js";
import { dateOf, dayNumber, weekdayOf } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";

/**
 * Calculation engine: how the securities held now moved together over a horizon, and how much of
 * the risk each one carries at today's weights (docs/domain.md, "Correlation between securities").
 * It is about prices, not about what was held when. No I/O.
 */

const ZERO = dec("0");
const ONE = dec("1");
const S = toDecimalString;
const MIN_DAYS = 20;
const MAX_SECURITIES = 15;
const TRADING_DAYS = dec("252");

/** A security held at the end of the horizon. */
export interface CorrelationInput {
  readonly security: string;
  /** Its value at the end of the horizon, EUR; above 0. */
  readonly value: DecimalString;
  /**
   * Date of its first price known from a provider; null when it has none or is priced by hand: it
   * is then left out.
   */
  readonly firstPrice: string | null;
  /** Its last known price on or before a date, in EUR per unit of today; null before the first. */
  readonly priceOn: (date: string) => Decimal | null;
}

export interface Correlations {
  /** t_0: the start of the horizon, or the latest first price of the securities. */
  readonly from: string;
  /** Weekdays in the sample. */
  readonly days: number;
  /** Largest value first. */
  readonly items: readonly {
    readonly security: string;
    readonly weight: DecimalString;
    /** Annualised. */
    readonly volatility: DecimalString;
    /** Null when the weighted portfolio never moved. */
    readonly riskShare: DecimalString | null;
  }[];
  /** Every pair, `a` before `b` in the order of the items; null when one of the two never moved. */
  readonly pairs: readonly {
    readonly a: string;
    readonly b: string;
    readonly correlation: DecimalString | null;
  }[];
  readonly averageCorrelation: DecimalString | null;
  /** Share of the value of everything held that the items make up. */
  readonly covered: DecimalString;
  /** Securities held that are left out (priced by hand, or beyond the largest). */
  readonly leftOut: number;
}

/**
 * Null when fewer than two securities have provider prices, or the sample is under 20 weekdays.
 * `start` is the day whose close the horizon starts from, `end` its last day.
 */
export function correlations(
  held: readonly CorrelationInput[],
  start: string,
  end: string,
): Correlations | null {
  const total = held.reduce((a, h) => a.plus(dec(h.value)), ZERO);
  const chosen = held
    .filter((h) => h.firstPrice !== null && h.firstPrice <= end)
    .sort((a, b) => dec(b.value).comparedTo(dec(a.value)))
    .slice(0, MAX_SECURITIES);
  if (chosen.length < 2 || total.isZero()) return null;

  let from = start;
  for (const c of chosen) if ((c.firstPrice as string) > from) from = c.firstPrice as string;
  const dates: string[] = [];
  for (let day = dayNumber(from) + 1; day <= dayNumber(end); day++) {
    if (weekdayOf(day) <= 4) dates.push(dateOf(day));
  }
  const n = dates.length;
  if (n < MIN_DAYS) return null;

  // Returns between consecutive sample dates, and what is left of each after its mean.
  const centred = chosen.map((c) => {
    let previous = c.priceOn(from);
    const returns = dates.map((date) => {
      const price = c.priceOn(date);
      const r =
        price === null || previous === null || previous.isZero()
          ? ZERO
          : price.div(previous).minus(ONE);
      previous = price;
      return r;
    });
    const mean = returns.reduce((a, r) => a.plus(r), ZERO).div(n);
    return returns.map((r) => r.minus(mean));
  });
  const k = chosen.length;
  const cov: Decimal[][] = Array.from({ length: k }, () => Array.from({ length: k }, () => ZERO));
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      const a = centred[i] as Decimal[];
      const b = centred[j] as Decimal[];
      let sum = ZERO;
      for (let t = 0; t < n; t++) {
        const x = a[t] as Decimal;
        const y = b[t] as Decimal;
        if (!x.isZero() && !y.isZero()) sum = sum.plus(x.times(y));
      }
      const c = sum.div(n - 1);
      (cov[i] as Decimal[])[j] = c;
      (cov[j] as Decimal[])[i] = c;
    }
  }
  const at = (i: number, j: number) => (cov[i] as Decimal[])[j] as Decimal;
  const deviations = chosen.map((_, i) => at(i, i).sqrt());

  const covered = chosen.reduce((a, c) => a.plus(dec(c.value)), ZERO);
  const weights = chosen.map((c) => dec(c.value).div(covered));
  // Σ_j w_j cov_ij for each i, and the variance of the weighted portfolio.
  const marginal = chosen.map((_, i) =>
    weights.reduce((a, w, j) => a.plus(w.times(at(i, j))), ZERO),
  );
  const variance = weights.reduce((a, w, i) => a.plus(w.times(marginal[i] as Decimal)), ZERO);

  const pairs: { a: string; b: string; correlation: DecimalString | null }[] = [];
  let sum = ZERO;
  let counted = 0;
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const si = deviations[i] as Decimal;
      const sj = deviations[j] as Decimal;
      const c = si.isZero() || sj.isZero() ? null : at(i, j).div(si.times(sj));
      if (c !== null) {
        sum = sum.plus(c);
        counted++;
      }
      pairs.push({
        a: (chosen[i] as CorrelationInput).security,
        b: (chosen[j] as CorrelationInput).security,
        correlation: c === null ? null : S(c),
      });
    }
  }
  return {
    from,
    days: n,
    items: chosen.map((c, i) => ({
      security: c.security,
      weight: S(weights[i] as Decimal),
      volatility: S((deviations[i] as Decimal).times(TRADING_DAYS.sqrt())),
      riskShare: variance.isZero()
        ? null
        : S((weights[i] as Decimal).times(marginal[i] as Decimal).div(variance)),
    })),
    pairs,
    averageCorrelation: counted === 0 ? null : S(sum.div(counted)),
    covered: S(covered.div(total)),
    leftOut: held.length - chosen.length,
  };
}
