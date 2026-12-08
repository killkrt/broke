import type { Decimal } from "decimal.js";
import { couponAmount, couponDates } from "./bond.ts";
import { type Area, areaOf } from "./countries.ts";
import { monthsBefore } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import {
  type AssetMovement,
  type AssetType,
  computePosition,
  type Income,
  isIncome,
  processingOrder,
} from "./position.ts";
import type { DatedPrice, DatedRate } from "./series.ts";

/**
 * Calculation engine, part 3: allocation, benchmark, calendar and latent tax (docs/domain.md,
 * "Analysis views" and "Latent tax estimate"). No I/O.
 */

const ZERO = dec("0");
const ONE = dec("1");
const HUNDRED = dec("100");

export type TaxClass = "standard" | "government";

const TAX_RATE: Readonly<Record<TaxClass, Decimal>> = {
  standard: dec("0.26"),
  government: dec("0.125"),
};
/** Gains on crypto-assets, from 2026 (Italian budget law 2025). */
const CRYPTO_TAX_RATE = dec("0.33");

// --- Allocation ---

export interface Holding {
  /** Identifies the security: the same one in two portfolios is one group. */
  readonly key: string;
  readonly type: AssetType;
  readonly currency: string;
  /** EUR. */
  readonly value: DecimalString;
  /** Country weights in percent of the value; null or empty when nothing is known. */
  readonly countries:
    | readonly { readonly country: string; readonly percent: DecimalString }[]
    | null;
  /** Class weights in percent of the value (`classWeights`); null when unassigned. */
  readonly classes: readonly ClassWeight[] | null;
}

/** Asset classes of the allocation (domain.md, Allocation, Class). */
export type AssetClass = "equity" | "bond" | "commodity" | "crypto" | "cash" | "other";
export const ASSET_CLASSES: readonly AssetClass[] = [
  "equity",
  "bond",
  "commodity",
  "crypto",
  "cash",
  "other",
];
/** What a fund's source publishes: every class but crypto. */
export type MixClass = Exclude<AssetClass, "crypto">;

export interface ClassWeight {
  readonly class: AssetClass;
  readonly percent: DecimalString;
}

const CLASS_OF_TYPE: Readonly<Record<Exclude<AssetType, "etf">, AssetClass>> = {
  stock: "equity",
  bond: "bond",
  crypto: "crypto",
  etc_etn: "commodity",
};

/**
 * Class weights of one security: the user's choice, else its type, else (an ETF) the mix its
 * source publishes; null when an ETF has neither (unassigned). The published mix is returned as
 * it is: `allocation` applies the rules on negative percentages and sums above 100.
 */
export function classWeights(
  type: AssetType,
  mix: readonly { readonly class: MixClass; readonly percent: DecimalString }[] | null,
  choice: AssetClass | null,
): readonly ClassWeight[] | null {
  if (choice) return [{ class: choice, percent: "100" }];
  if (type !== "etf") return [{ class: CLASS_OF_TYPE[type], percent: "100" }];
  return mix && mix.length > 0 ? mix : null;
}

export interface Share<K extends string = string> {
  readonly key: K;
  readonly value: DecimalString;
  /** Fraction of the total. */
  readonly share: DecimalString;
}

export interface AreaShare extends Share<Area> {
  readonly countries: readonly Share[];
}

export interface Allocation {
  readonly total: DecimalString;
  readonly class: readonly Share<AssetClass | "unassigned">[];
  readonly type: readonly Share<AssetType>[];
  readonly currency: readonly Share[];
  readonly security: readonly Share[];
  readonly area: readonly AreaShare[];
}

function add(into: Map<string, Decimal>, key: string, value: Decimal): void {
  into.set(key, (into.get(key) ?? ZERO).plus(value));
}

function shares<K extends string>(
  groups: ReadonlyMap<string, Decimal>,
  total: Decimal,
): Share<K>[] {
  return [...groups]
    .filter(([, v]) => !v.isZero())
    .sort((a, b) => b[1].comparedTo(a[1]) || a[0].localeCompare(b[0]))
    .map(([key, v]) => ({
      key: key as K,
      value: toDecimalString(v),
      share: toDecimalString(v.div(total)),
    }));
}

/**
 * A value split by weights in percent: negative ones ignored, divided by their sum when that is
 * above 100. `rest` is what is missing to 100 (zero when they reach it); null when no weight is
 * left.
 */
function spread<K extends string>(
  value: Decimal,
  weights: readonly { readonly key: K; readonly percent: DecimalString }[],
): { parts: [K, Decimal][]; rest: Decimal } | null {
  const kept = weights
    .map((w) => ({ key: w.key, percent: dec(w.percent) }))
    .filter((w) => w.percent.greaterThan(ZERO));
  if (kept.length === 0) return null;
  const sum = kept.reduce((t, w) => t.plus(w.percent), ZERO);
  const base = sum.greaterThan(HUNDRED) ? sum : HUNDRED;
  let rest = value;
  const parts = kept.map((w): [K, Decimal] => {
    const part = value.times(w.percent).div(base);
    rest = rest.minus(part);
    return [w.key, part];
  });
  // 50-digit divisions may leave a residue far below any displayed figure.
  return { parts, rest: sum.lessThan(HUNDRED) ? rest : ZERO };
}

/**
 * Weights of one security in percent, with the rules of the allocation (negative ones ignored,
 * above 100 divided by their sum, what is missing to 100 is other); largest first. Null when no
 * weight is left.
 */
export function percentSplit<K extends string>(
  weights: readonly { readonly key: K; readonly percent: DecimalString }[],
): { key: K | "other"; percent: DecimalString }[] | null {
  const split = spread(HUNDRED, weights);
  if (!split) return null;
  const sums = new Map<string, Decimal>();
  for (const [key, part] of split.parts) add(sums, key, part);
  if (!split.rest.isZero()) add(sums, "other", split.rest);
  return shares<K | "other">(sums, HUNDRED).map((s) => ({ key: s.key, percent: s.value }));
}

export function allocation(holdings: readonly Holding[]): Allocation {
  const cls = new Map<string, Decimal>();
  const type = new Map<string, Decimal>();
  const currency = new Map<string, Decimal>();
  const security = new Map<string, Decimal>();
  const area = new Map<string, Decimal>();
  const countries = new Map<string, Map<string, Decimal>>();
  let total = ZERO;
  for (const h of holdings) {
    const value = dec(h.value);
    if (value.isZero()) continue;
    total = total.plus(value);
    add(type, h.type, value);
    add(currency, h.currency, value);
    add(security, h.key, value);

    const byClass = spread(
      value,
      (h.classes ?? []).map((c) => ({ key: c.class, percent: c.percent })),
    );
    if (!byClass) add(cls, "unassigned", value);
    else {
      for (const [key, part] of byClass.parts) add(cls, key, part);
      if (!byClass.rest.isZero()) add(cls, "other", byClass.rest);
    }

    const byCountry =
      h.type === "etc_etn" || h.type === "crypto"
        ? null
        : spread(
            value,
            (h.countries ?? []).map((c) => ({ key: c.country, percent: c.percent })),
          );
    if (!byCountry) {
      add(area, "unassigned", value);
      continue;
    }
    for (const [country, part] of byCountry.parts) {
      const key = areaOf(country);
      add(area, key, part);
      if (key === "other") continue;
      const list = countries.get(key) ?? new Map<string, Decimal>();
      countries.set(key, list);
      add(list, country, part);
    }
    if (!byCountry.rest.isZero()) add(area, "other", byCountry.rest);
  }
  return {
    total: toDecimalString(total),
    class: shares<AssetClass | "unassigned">(cls, total),
    type: shares<AssetType>(type, total),
    currency: shares(currency, total),
    security: shares(security, total),
    area: shares<Area>(area, total).map((a) => ({
      ...a,
      countries: shares(countries.get(a.key) ?? new Map(), total),
    })),
  };
}

// --- Latent tax ---

/** Estimate on one position's unrealised gain (EUR); 0 at a loss. */
export function latentTax(gain: DecimalString, taxClass: TaxClass, type: AssetType): DecimalString {
  const g = dec(gain);
  const rate = type === "crypto" ? CRYPTO_TAX_RATE : TAX_RATE[taxClass];
  return toDecimalString(g.greaterThan(ZERO) ? g.times(rate) : ZERO);
}

// --- Calendar ---

/** The same day `months` later; the last day of the month when it does not exist there. */
export function monthsAfter(date: string, months: number): string {
  return monthsBefore(date, -months);
}

export interface CalendarPosition {
  readonly type: AssetType;
  readonly taxClass: TaxClass;
  /** Movements of the asset in one portfolio. */
  readonly movements: readonly AssetMovement[];
  readonly bond: {
    readonly maturity: string;
    /** Annual, percent. */
    readonly rate: DecimalString;
    readonly frequency: number;
  } | null;
  /** Today's rate of the asset currency. */
  readonly fxRate: DecimalString;
  /** Today's rate of the currency a dividend was recorded in. */
  readonly rateOf: (dividend: Income) => DecimalString;
}

export type CalendarKind = "coupon" | "redemption" | "dividend";

export interface CalendarEvent {
  readonly date: string;
  readonly kind: CalendarKind;
  /** EUR, at today's rate. */
  readonly gross: DecimalString;
  readonly withheld: DecimalString;
  readonly net: DecimalString;
  readonly estimate: boolean;
}

/** Coupons and expected dividends of the next year, and the redemption whatever its date. */
export function calendarEvents(position: CalendarPosition, today: string): CalendarEvent[] {
  const ordered = processingOrder(position.movements);
  const { steps, state } = computePosition(position.type, ordered);
  const held = dec(state.quantity);
  if (held.isZero()) return [];
  const until = monthsAfter(today, 12);
  const out: CalendarEvent[] = [];
  const push = (
    date: string,
    kind: CalendarKind,
    gross: Decimal,
    withheld: Decimal,
    rate: DecimalString,
  ) => {
    const x = dec(rate);
    out.push({
      date,
      kind,
      gross: toDecimalString(gross.div(x)),
      withheld: toDecimalString(withheld.div(x)),
      net: toDecimalString(gross.minus(withheld).div(x)),
      estimate: kind === "dividend",
    });
  };

  if (position.bond) {
    const { maturity, rate, frequency } = position.bond;
    if (!dec(rate).isZero()) {
      const recorded = new Set(ordered.flatMap((m) => (m.type === "coupon" ? [m.date] : [])));
      for (const date of couponDates(maturity, frequency, today, until)) {
        if (recorded.has(date)) continue;
        const gross = dec(couponAmount(state.quantity, rate, frequency));
        push(date, "coupon", gross, gross.times(TAX_RATE[position.taxClass]), position.fxRate);
      }
    }
    if (maturity >= today) push(maturity, "redemption", held, ZERO, position.fxRate);
  }

  for (const m of ordered) {
    if (m.type !== "dividend" || m.date > today) continue;
    const date = monthsAfter(m.date, 12);
    if (date <= today) continue;
    // Quantity at the end of the day before, in today's units.
    let before = ZERO;
    for (const [i, s] of ordered.entries()) {
      if (s.date < m.date) before = dec(steps[i]?.quantity ?? "0");
      else if (s.type === "split") before = before.times(dec(s.splitNew)).div(dec(s.splitOld));
    }
    if (before.isZero()) continue;
    const scale = held.div(before);
    push(
      date,
      "dividend",
      dec(m.grossAmount).times(scale),
      dec(m.taxWithheld).times(scale),
      position.rateOf(m),
    );
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface YearIncome {
  readonly year: number;
  /** Net of withholding, EUR, like every amount here. */
  readonly dividends: DecimalString;
  readonly coupons: DecimalString;
  /** Accrued interest received on sells minus paid on buys. */
  readonly accrued: DecimalString;
  readonly total: DecimalString;
}

/** Income received per calendar year, from the first movement's year to `lastYear`. */
export function incomeByYear(movements: readonly AssetMovement[], lastYear: number): YearIncome[] {
  let first = lastYear;
  const sums = new Map<number, { dividend: Decimal; coupon: Decimal; accrued: Decimal }>();
  for (const m of movements) {
    const year = Number(m.date.slice(0, 4));
    if (year < first) first = year;
    const s = sums.get(year) ?? { dividend: ZERO, coupon: ZERO, accrued: ZERO };
    sums.set(year, s);
    if (isIncome(m)) {
      s[m.type] = s[m.type].plus(dec(m.grossAmount).minus(dec(m.taxWithheld)).div(dec(m.fxRate)));
    } else if (m.type !== "split" && m.accruedInterest) {
      const a = dec(m.accruedInterest).div(dec(m.fxRate));
      s.accrued = m.type === "buy" ? s.accrued.minus(a) : s.accrued.plus(a);
    }
  }
  const out: YearIncome[] = [];
  for (let year = first; year <= lastYear; year++) {
    const s = sums.get(year) ?? { dividend: ZERO, coupon: ZERO, accrued: ZERO };
    out.push({
      year,
      dividends: toDecimalString(s.dividend),
      coupons: toDecimalString(s.coupon),
      accrued: toDecimalString(s.accrued),
      total: toDecimalString(s.dividend.plus(s.coupon).plus(s.accrued)),
    });
  }
  return out;
}

export interface MonthIncome {
  /** YYYY-MM */
  readonly month: string;
  /** Received, net, EUR; 0 in the months after today's. */
  readonly dividends: DecimalString;
  readonly coupons: DecimalString;
  /** Coupons and expected dividends of the calendar, net; 0 in the months before today's. */
  readonly expected: DecimalString;
}

/** `months` after (or before) the month `YYYY-MM`. */
function shiftMonth(month: string, months: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/**
 * Income by month (domain.md "Calendar"): 24 calendar months, from 11 before today's to 12 after
 * it. Received dividends and coupons (net, at each movement's rate, accrued interest left out) up
 * to today's month; from today's month on, the net amounts of the calendar's receipts.
 */
export function incomeByMonth(
  movements: readonly AssetMovement[],
  events: readonly Pick<CalendarEvent, "date" | "kind" | "net">[],
  today: string,
): MonthIncome[] {
  const current = today.slice(0, 7);
  const sums = new Map<string, { dividend: Decimal; coupon: Decimal; expected: Decimal }>();
  for (let i = -11; i <= 12; i++) {
    sums.set(shiftMonth(current, i), { dividend: ZERO, coupon: ZERO, expected: ZERO });
  }
  for (const m of movements) {
    const month = m.date.slice(0, 7);
    const s = sums.get(month);
    if (!s || month > current || !isIncome(m)) continue;
    s[m.type] = s[m.type].plus(dec(m.grossAmount).minus(dec(m.taxWithheld)).div(dec(m.fxRate)));
  }
  for (const e of events) {
    const month = e.date.slice(0, 7);
    const s = sums.get(month);
    if (!s || month < current || e.kind === "redemption") continue;
    s.expected = s.expected.plus(dec(e.net));
  }
  return [...sums].map(([month, s]) => ({
    month,
    dividends: toDecimalString(s.dividend),
    coupons: toDecimalString(s.coupon),
    expected: toDecimalString(s.expected),
  }));
}

/**
 * What the calendar expects in the next 12 months (net coupons and expected dividends), and what
 * it is of the invested capital and of the value; a yield is null when its divisor is 0.
 */
export function expectedIncome(
  events: readonly Pick<CalendarEvent, "kind" | "net">[],
  investedCapital: DecimalString,
  value: DecimalString,
): {
  readonly total: DecimalString;
  readonly onCost: DecimalString | null;
  readonly onValue: DecimalString | null;
} {
  const total = events
    .filter((e) => e.kind !== "redemption")
    .reduce((a, e) => a.plus(dec(e.net)), ZERO);
  const over = (base: DecimalString) =>
    dec(base).isZero() ? null : toDecimalString(total.div(dec(base)));
  return { total: toDecimalString(total), onCost: over(investedCapital), onValue: over(value) };
}

export interface YearMaturities {
  readonly year: number;
  /** EUR at today's rate. */
  readonly amount: DecimalString;
  readonly count: number;
}

/** Redemptions per calendar year, from the first to the last; a year in between with none has 0. */
export function maturitiesByYear(
  events: readonly Pick<CalendarEvent, "date" | "kind" | "gross">[],
): YearMaturities[] {
  const sums = new Map<number, { amount: Decimal; count: number }>();
  for (const e of events) {
    if (e.kind !== "redemption") continue;
    const year = Number(e.date.slice(0, 4));
    const s = sums.get(year) ?? { amount: ZERO, count: 0 };
    sums.set(year, { amount: s.amount.plus(dec(e.gross)), count: s.count + 1 });
  }
  if (sums.size === 0) return [];
  const years = [...sums.keys()];
  const out: YearMaturities[] = [];
  for (let year = Math.min(...years); year <= Math.max(...years); year++) {
    const s = sums.get(year);
    out.push({ year, amount: toDecimalString(s?.amount ?? ZERO), count: s?.count ?? 0 });
  }
  return out;
}

// --- Benchmark ---

export interface BenchmarkInput {
  /** Known prices, oldest first, one per date. */
  readonly prices: readonly DatedPrice[];
  /** ECB rates of its currency, oldest first; null when it is EUR. */
  readonly rates: readonly DatedRate[] | null;
}

export interface BenchmarkSeries {
  /** The day the line starts from 0: the horizon's start, or the first price known after it. */
  readonly since: string;
  /** Price in EUR on `since`. */
  readonly basePrice: DecimalString;
  /** One per date asked for; null before `since`. */
  readonly values: readonly (DecimalString | null)[];
}

/** Last known value on or before each day; dates ascending. */
function lookup<T extends { date: string }>(points: readonly T[]) {
  let i = -1;
  return (date: string): T | null => {
    while (i + 1 < points.length && (points[i + 1] as T).date <= date) i++;
    return points[i] ?? null;
  };
}

/**
 * Return from `start` on each of `dates` (ascending, from `start` on); null when no price is known
 * by the last of them.
 */
export function benchmarkSeries(
  input: BenchmarkInput,
  start: string,
  dates: readonly string[],
): BenchmarkSeries | null {
  const last = dates.at(-1) ?? start;
  const firstPrice = input.prices[0]?.date;
  if (firstPrice === undefined || firstPrice > last) return null;
  // Without a rate it cannot be compared in euro.
  if (input.rates?.length === 0) return null;
  const since = firstPrice > start ? firstPrice : start;
  const price = lookup(input.prices);
  const rate = lookup(input.rates ?? []);
  const inEur = (date: string): Decimal => {
    const p = dec((price(date) as DatedPrice).price);
    if (input.rates === null) return p;
    return p.div(dec((rate(date) ?? input.rates[0])?.rate ?? "1"));
  };
  const base = inEur(since);
  if (base.isZero()) return null;
  return {
    since,
    basePrice: toDecimalString(base),
    values: dates.map((d) => (d < since ? null : toDecimalString(inEur(d).div(base).minus(ONE)))),
  };
}
