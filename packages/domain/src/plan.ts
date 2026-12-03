import { Decimal } from "decimal.js";
import { dateOf, dayNumber } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import { type AssetMovement, priceFactor, processingOrder, type Trade } from "./position.ts";
import { type SeriesPosition, unitPricer } from "./series.ts";

/**
 * Savings plan (PAC), docs/domain.md "Savings plan (PAC)". Pure: the server reads the plan, its
 * links, the portfolio's movements and the prices; these functions compute the numbers, the
 * purchases of the month, a month's record, month by month, the series and the check on the links.
 * Nothing here refuses a definition: sums, states and dates are the API's to check.
 *
 * Amounts are EUR. Weights, shares and every percentage in the results are fractions (0.65 for
 * 65%); weights and shares of the definition are percents as entered ("65").
 */

export type PlanId = string | number;

export interface PlanClass {
  readonly id: PlanId;
  readonly name: string;
  /** Percent of the plan, "0" when retired. */
  readonly weight: DecimalString;
  readonly retired: boolean;
}

export interface PlanSecurity {
  readonly id: PlanId;
  readonly classId: PlanId;
  readonly assetId: PlanId;
  /** Percent of the class, "0" when retired. */
  readonly share: DecimalString;
  readonly fractional: boolean;
  readonly retired: boolean;
}

export interface PlanDefinition {
  /** T, EUR. */
  readonly target: DecimalString;
  /** D */
  readonly targetDate: string;
  /** B, EUR; null without a budget. */
  readonly budget: DecimalString | null;
  readonly createdOn: string;
  /** Set when the plan is closed: its numbers are read at this date. */
  readonly closedOn: string | null;
  /** In the order of the plan. */
  readonly classes: readonly PlanClass[];
  /** In the order of the plan. */
  readonly securities: readonly PlanSecurity[];
}

/**
 * One asset of the plan as its portfolio has it: every movement of the asset in the plan's
 * portfolio (linked or not) with the prices of the valuation series. For an asset the portfolio has
 * never traded: no movements, no trade prices.
 */
export interface PlanAsset {
  readonly assetId: PlanId;
  readonly position: SeriesPosition;
}

export interface PlanInput {
  readonly plan: PlanDefinition;
  readonly assets: readonly PlanAsset[];
  /** Ids of the movements linked to the plan. */
  readonly linked: ReadonlySet<PlanId>;
}

export interface PlanSecurityFigures {
  readonly securityId: PlanId;
  readonly assetId: PlanId;
  readonly classId: PlanId;
  readonly retired: boolean;
  readonly fractional: boolean;
  /** q_i */
  readonly units: DecimalString;
  /** dep_i */
  readonly deposited: DecimalString;
  /** p_i, EUR per unit; null when the security has no price (flagged). */
  readonly price: DecimalString | null;
  /** V_i */
  readonly value: DecimalString;
  /** t_i */
  readonly target: DecimalString;
  /** Q_i */
  readonly targetUnits: DecimalString;
  /** M_i */
  readonly missing: DecimalString;
  /** min(1, q_i / Q_i); null for a retired security or one without a price. */
  readonly progress: DecimalString | null;
  /** V_i / V */
  readonly weight: DecimalString;
  /** V_i / V − t_i */
  readonly difference: DecimalString;
  /** The portfolio's own quantity on the day. */
  readonly held: DecimalString;
  readonly noPrice: boolean;
  /** q_i above what the portfolio holds: the plan counts units that are no longer there. */
  readonly moreThanHeld: boolean;
  /** b_i: units of the linked buys of the month, in the day's units. */
  readonly bought: DecimalString;
  /** A_i */
  readonly asked: DecimalString;
  /** A_i · p_i */
  readonly askedAmount: DecimalString;
  /** N_i */
  readonly toBuy: DecimalString;
  /** N_i · p_i */
  readonly toBuyCost: DecimalString;
}

export interface PlanClassFigures {
  readonly classId: PlanId;
  readonly name: string;
  readonly retired: boolean;
  /** Σ t_i */
  readonly target: DecimalString;
  readonly deposited: DecimalString;
  readonly value: DecimalString;
  readonly gain: DecimalString;
  readonly weight: DecimalString;
  readonly difference: DecimalString;
  /** Σ N_i · p_i */
  readonly proposed: DecimalString;
}

export interface PlanThisMonth {
  /** I: cost of the linked buys of the month, fees included. */
  readonly invested: DecimalString;
  readonly proposed: DecimalString;
  /** B − I − proposed; null without a budget. */
  readonly margin: DecimalString | null;
  /** Dep + max(0, B·m − I); null without a budget. */
  readonly budgetAlone: DecimalString | null;
  /** Buys of the plan's securities in its portfolio dated in the month and not linked. */
  readonly notLinked: number;
}

export interface PlanFigures {
  /** d: today, or the closing date of a closed plan. */
  readonly date: string;
  readonly closed: boolean;
  readonly deposited: DecimalString;
  readonly value: DecimalString;
  readonly gain: DecimalString;
  /** G / Dep; null when Dep ≤ 0. */
  readonly gainPercent: DecimalString | null;
  /** Dep / T, not capped. */
  readonly progress: DecimalString;
  readonly reached: boolean;
  /** Never for a closed plan. */
  readonly late: boolean;
  /** R */
  readonly left: DecimalString;
  /** m */
  readonly monthsLeft: number;
  readonly requiredPerMonth: DecimalString;
  /** C */
  readonly capital: DecimalString;
  readonly securities: readonly PlanSecurityFigures[];
  readonly classes: readonly PlanClassFigures[];
  /** Purchases of the month; null for a closed plan. */
  readonly thisMonth: PlanThisMonth | null;
}

// From dec, so that every result keeps its 50 significant digits (decimal.ts).
const ZERO = dec("0");
const ONE = dec("1");
const HUNDRED = dec("100");

const s = toDecimalString;
const max0 = (v: Decimal) => (v.isNegative() ? ZERO : v);

export const monthOf = (date: string) => date.slice(0, 7);

export function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

/** m: the calendar months from that of `d` to that of `target`, both included, at least 1. */
export function monthsLeft(d: string, target: string): number {
  const [yd, md] = d.split("-").map(Number) as [number, number];
  const [yt, mt] = target.split("-").map(Number) as [number, number];
  return Math.max(1, (yt - yd) * 12 + mt - md + 1);
}

const isTrade = (m: AssetMovement): m is Trade =>
  m.type === "buy" || m.type === "sell" || m.type === "redemption";

/** One asset's movements and prices, ready for the plan. */
interface Book {
  readonly assetId: PlanId;
  readonly f: Decimal;
  /** In the processing order. */
  readonly movements: readonly AssetMovement[];
  readonly price: (date: string) => Decimal | null;
}

const EMPTY: SeriesPosition = {
  type: "etf",
  movements: [],
  prices: [],
  restatable: false,
  tradePrices: [],
  rates: null,
  tradeRates: [],
};

function books(input: PlanInput): Map<PlanId, Book> {
  const out = new Map<PlanId, Book>();
  for (const a of input.assets) {
    out.set(a.assetId, {
      assetId: a.assetId,
      f: priceFactor(a.position.type),
      movements: processingOrder(a.position.movements),
      price: unitPricer(a.position),
    });
  }
  return out;
}

function bookOf(map: Map<PlanId, Book>, assetId: PlanId): Book {
  return (
    map.get(assetId) ?? {
      assetId,
      f: ONE,
      movements: [],
      price: unitPricer(EMPTY),
    }
  );
}

const splitRatio = (m: AssetMovement) =>
  m.type === "split" ? dec(m.splitNew).div(dec(m.splitOld)) : ONE;

const applySplit = (q: Decimal, m: AssetMovement) =>
  q.times(splitRatio(m)).toDecimalPlaces(8, Decimal.ROUND_DOWN);

/** Cost of a buy (n·p·f/x + c) or proceeds of a sell (n·p·f/x − c), EUR. */
function cashOf(m: Trade, f: Decimal): Decimal {
  const gross = dec(m.quantity).times(dec(m.price)).times(f).div(dec(m.fxRate));
  return m.type === "buy" ? gross.plus(dec(m.fees)) : gross.minus(dec(m.fees));
}

interface Walk {
  /** q_i */
  units: Decimal;
  /** dep_i */
  deposited: Decimal;
  /** The portfolio's own quantity. */
  held: Decimal;
  /** The first date on which the plan's units went below 0. */
  negativeOn: string | null;
}

/** The plan's units and deposits and the portfolio's quantity of one asset, up to `date`. */
function walk(book: Book, linked: ReadonlySet<PlanId>, date: string): Walk {
  let units = ZERO;
  let deposited = ZERO;
  let held = ZERO;
  let negativeOn: string | null = null;
  for (const m of book.movements) {
    if (m.date > date) break;
    if (m.type === "split") {
      units = applySplit(units, m);
      held = applySplit(held, m);
      continue;
    }
    if (!isTrade(m)) continue;
    const n = dec(m.quantity);
    held = m.type === "buy" ? held.plus(n) : held.minus(n);
    if (!linked.has(m.id) || m.type === "redemption") continue;
    if (m.type === "buy") {
      units = units.plus(n);
      deposited = deposited.plus(cashOf(m, book.f));
    } else {
      units = units.minus(n);
      deposited = deposited.minus(cashOf(m, book.f));
      if (units.isNegative() && negativeOn === null) negativeOn = m.date;
    }
  }
  return { units, deposited, held, negativeOn };
}

/**
 * Units and cost of the linked buys dated in `month` up to `end`, units in those of `end` (each buy
 * multiplied by the new/old of the splits after it up to `end`).
 */
function boughtIn(
  book: Book,
  linked: ReadonlySet<PlanId>,
  month: string,
  end: string,
): { units: Decimal; cost: Decimal } {
  let units = ZERO;
  let cost = ZERO;
  const ordered = book.movements;
  for (const [i, m] of ordered.entries()) {
    if (m.date > end) break;
    if (m.type !== "buy" || monthOf(m.date) !== month || !linked.has(m.id)) continue;
    let n = dec(m.quantity);
    for (const later of ordered.slice(i + 1)) {
      if (later.date > end) break;
      if (later.type === "split" && later.date > m.date) n = n.times(splitRatio(later));
    }
    units = units.plus(n);
    cost = cost.plus(cashOf(m, book.f));
  }
  return { units, cost };
}

const roundUnits = (v: Decimal, fractional: boolean) =>
  v.toDecimalPlaces(fractional ? 8 : 0, Decimal.ROUND_HALF_UP);

/** Every number of "Numbers" and "This month" on day `d`, with the definition as given. */
function figuresOn(input: PlanInput, d: string, closed: boolean): PlanFigures {
  const { plan, linked } = input;
  const map = books(input);
  const classes = new Map(plan.classes.map((c) => [c.id, c]));
  const month = monthOf(d);

  const rows = plan.securities.map((sec) => {
    const book = bookOf(map, sec.assetId);
    const w = walk(book, linked, d);
    const raw = book.price(d);
    const price = raw && !raw.isZero() ? raw : null;
    const cls = classes.get(sec.classId);
    const target =
      sec.retired || !cls ? ZERO : dec(cls.weight).times(dec(sec.share)).div(HUNDRED).div(HUNDRED);
    return {
      sec,
      book,
      ...w,
      price,
      value: price ? w.units.times(price) : ZERO,
      target,
      bought: boughtIn(book, linked, month, d),
    };
  });

  const deposited = rows.reduce((a, r) => a.plus(r.deposited), ZERO);
  const value = rows.reduce((a, r) => a.plus(r.value), ZERO);
  const T = dec(plan.target);
  const reached = deposited.greaterThanOrEqualTo(T);
  const left = max0(T.minus(deposited));
  const m = monthsLeft(d, plan.targetDate);
  const capital = value.plus(left);
  const invested = rows.reduce((a, r) => a.plus(r.bought.cost), ZERO);

  const securities = rows.map((r): PlanSecurityFigures => {
    const priced = r.price !== null;
    const Q =
      r.sec.retired || !r.price
        ? ZERO
        : roundUnits(capital.times(r.target).div(r.price), r.sec.fractional);
    const M = priced ? max0(Q.minus(r.units)) : ZERO;
    const b = r.bought.units;
    const A =
      reached || r.sec.retired || !priced ? ZERO : roundUnits(M.plus(b).div(m), r.sec.fractional);
    const N = max0(A.minus(b));
    const p = r.price ?? ZERO;
    const weight = value.isZero() ? ZERO : r.value.div(value);
    let progress: Decimal | null = null;
    if (!r.sec.retired && priced)
      progress = Q.isZero() ? ONE : r.units.lessThan(Q) ? r.units.div(Q) : ONE;
    return {
      securityId: r.sec.id,
      assetId: r.sec.assetId,
      classId: r.sec.classId,
      retired: r.sec.retired,
      fractional: r.sec.fractional,
      units: s(r.units),
      deposited: s(r.deposited),
      price: r.price ? s(r.price) : null,
      value: s(r.value),
      target: s(r.target),
      targetUnits: s(Q),
      missing: s(M),
      progress: progress ? s(progress) : null,
      weight: s(weight),
      difference: s(weight.minus(r.target)),
      held: s(r.held),
      noPrice: !priced,
      moreThanHeld: r.units.greaterThan(r.held),
      bought: s(b),
      asked: s(A),
      askedAmount: s(A.times(p)),
      toBuy: s(N),
      toBuyCost: s(N.times(p)),
    };
  });

  const classFigures = plan.classes.map((c): PlanClassFigures => {
    const own = securities.filter((x) => x.classId === c.id);
    const total = (pick: (x: PlanSecurityFigures) => DecimalString) =>
      own.reduce((a, x) => a.plus(dec(pick(x))), ZERO);
    const dep = total((x) => x.deposited);
    const val = total((x) => x.value);
    const weight = total((x) => x.weight);
    const target = total((x) => x.target);
    return {
      classId: c.id,
      name: c.name,
      retired: c.retired,
      target: s(target),
      deposited: s(dep),
      value: s(val),
      gain: s(val.minus(dep)),
      weight: s(weight),
      difference: s(weight.minus(target)),
      proposed: s(total((x) => x.toBuyCost)),
    };
  });

  const proposed = securities.reduce((a, x) => a.plus(dec(x.toBuyCost)), ZERO);
  const B = plan.budget === null ? null : dec(plan.budget);
  const planAssets = new Set(plan.securities.map((x) => x.assetId));
  let notLinked = 0;
  for (const r of rows) {
    if (!planAssets.has(r.book.assetId)) continue;
    for (const mv of r.book.movements) {
      if (mv.type === "buy" && mv.date <= d && monthOf(mv.date) === month && !linked.has(mv.id))
        notLinked++;
    }
  }
  const gain = value.minus(deposited);
  return {
    date: d,
    closed,
    deposited: s(deposited),
    value: s(value),
    gain: s(gain),
    gainPercent: deposited.isPositive() && !deposited.isZero() ? s(gain.div(deposited)) : null,
    progress: s(deposited.div(T)),
    reached,
    late: !closed && !reached && plan.targetDate < d,
    left: s(left),
    monthsLeft: m,
    requiredPerMonth: s(left.div(m)),
    capital: s(capital),
    securities,
    classes: classFigures,
    thisMonth: closed
      ? null
      : {
          invested: s(invested),
          proposed: s(proposed),
          margin: B ? s(B.minus(invested).minus(proposed)) : null,
          budgetAlone: B ? s(deposited.plus(max0(B.times(m).minus(invested)))) : null,
          notLinked,
        },
  };
}

/** The day a plan is read at: today, or its closing date once closed. */
export const planDay = (plan: PlanDefinition, today: string) => plan.closedOn ?? today;

/** domain.md "Numbers" and "This month", read on `today` (a closed plan at its closing date). */
export function planFigures(input: PlanInput, today: string): PlanFigures {
  return figuresOn(input, planDay(input.plan, today), input.plan.closedOn !== null);
}

/** A row of the month record (table plan_months). */
export interface PlanMonthRecord {
  readonly month: string;
  readonly assetId: PlanId;
  readonly classId: PlanId | null;
  /** The class's name when the month was recorded. */
  readonly className: string;
  readonly askedUnits: DecimalString;
  /** EUR per unit on the day of the record; null when there was none. */
  readonly price: DecimalString | null;
  readonly askedAmount: DecimalString;
}

/**
 * What `month` asked, as at its last day (at the closing date for a closed plan's closing month),
 * with the definition as given: the one in force then. One row per security, retired ones included.
 */
export function recordMonth(input: PlanInput, month: string): PlanMonthRecord[] {
  const { plan } = input;
  const closing = plan.closedOn !== null && monthOf(plan.closedOn) === month;
  const at = closing ? (plan.closedOn as string) : lastDayOf(month);
  const figures = figuresOn(input, at, false);
  const names = new Map(plan.classes.map((c) => [c.id, c.name]));
  return figures.securities.map((x) => ({
    month,
    assetId: x.assetId,
    classId: x.classId,
    className: names.get(x.classId) ?? "",
    askedUnits: x.asked,
    price: x.price,
    askedAmount: x.askedAmount,
  }));
}

/**
 * The months that have ended and are not recorded yet, oldest first: from the plan's creation (or
 * after `recordedThrough`) to the month before `today`'s. None for a closed plan, whose months up to
 * the closing one were recorded when it closed.
 */
export function monthsToRecord(
  plan: PlanDefinition,
  recordedThrough: string | null,
  today: string,
): string[] {
  if (plan.closedOn !== null) return [];
  const out: string[] = [];
  const current = monthOf(today);
  let month = recordedThrough === null ? monthOf(plan.createdOn) : nextMonth(recordedThrough);
  while (month < current) {
    out.push(month);
    month = nextMonth(month);
  }
  return out;
}

export interface PlanMonthRow {
  readonly assetId: PlanId;
  /** The class shown: that of the record (by its current name, or its name then when it is gone). */
  readonly classId: PlanId | null;
  readonly className: string | null;
  /** A_i; null when the month asked nothing of it (before the plan, or not in the record). */
  readonly asked: DecimalString | null;
  readonly price: DecimalString | null;
  readonly askedAmount: DecimalString | null;
  /** Units of the linked buys of the month, in the units of its last day. */
  readonly bought: DecimalString;
  readonly boughtCost: DecimalString;
}

export interface PlanMonth {
  readonly month: string;
  /** before: bought only; recorded: asked from the record; live: the current month. */
  readonly kind: "before" | "recorded" | "live";
  readonly rows: readonly PlanMonthRow[];
  /** b_i ≥ A_i for every security of the record; null when nothing was asked (before the plan). */
  readonly fullyBought: boolean | null;
}

/**
 * domain.md "Month by month", from the first month with a linked buy or the plan's creation to the
 * current month (the closing month for a closed plan). Ended months take their asked figures from
 * `records`; the current month of an active plan is live.
 */
export function planMonths(
  input: PlanInput,
  records: readonly PlanMonthRecord[],
  today: string,
): PlanMonth[] {
  const { plan, linked } = input;
  const d = planDay(plan, today);
  const map = books(input);
  const current = monthOf(d);
  const names = new Map(plan.classes.map((c) => [c.id, c.name]));
  const classOfAsset = new Map(plan.securities.map((x) => [x.assetId, x.classId]));
  let first = monthOf(plan.createdOn);
  for (const book of map.values()) {
    for (const m of book.movements) {
      if (m.type === "buy" && m.date <= d && linked.has(m.id) && monthOf(m.date) < first) {
        first = monthOf(m.date);
      }
    }
  }
  const live = plan.closedOn === null ? figuresOn(input, d, false) : null;
  const out: PlanMonth[] = [];
  for (let month = first; month <= current; month = nextMonth(month)) {
    const end = month === current ? d : lastDayOf(month);
    const bought = (assetId: PlanId) => boughtIn(bookOf(map, assetId), linked, month, end);
    const rows: PlanMonthRow[] = [];
    const seen = new Set<PlanId>();
    const shown = (classId: PlanId | null, then: string | null) =>
      classId !== null && names.has(classId)
        ? { classId, className: names.get(classId) as string }
        : { classId: null, className: then };
    let kind: PlanMonth["kind"] = "before";
    const recorded = records.filter((r) => r.month === month);
    if (month === current && live) {
      kind = "live";
      for (const x of live.securities) {
        const b = bought(x.assetId);
        seen.add(x.assetId);
        rows.push({
          assetId: x.assetId,
          ...shown(x.classId, null),
          asked: x.asked,
          price: x.price,
          askedAmount: x.askedAmount,
          bought: s(b.units),
          boughtCost: s(b.cost),
        });
      }
    } else if (recorded.length > 0) {
      kind = "recorded";
      for (const r of recorded) {
        const b = bought(r.assetId);
        seen.add(r.assetId);
        rows.push({
          assetId: r.assetId,
          ...shown(r.classId, r.className),
          asked: r.askedUnits,
          price: r.price,
          askedAmount: r.askedAmount,
          bought: s(b.units),
          boughtCost: s(b.cost),
        });
      }
    }
    const asked = rows.slice();
    for (const book of map.values()) {
      if (seen.has(book.assetId)) continue;
      const b = bought(book.assetId);
      if (b.units.isZero() && b.cost.isZero()) continue;
      rows.push({
        assetId: book.assetId,
        ...shown(classOfAsset.get(book.assetId) ?? null, null),
        asked: null,
        price: null,
        askedAmount: null,
        bought: s(b.units),
        boughtCost: s(b.cost),
      });
    }
    out.push({
      month,
      kind,
      rows,
      fullyBought:
        kind === "before"
          ? null
          : asked.every((r) => dec(r.bought).greaterThanOrEqualTo(dec(r.asked ?? "0"))),
    });
  }
  return out;
}

export interface PlanSeriesDay {
  readonly date: string;
  /** Dep_t */
  readonly deposited: DecimalString;
  /** V_t */
  readonly value: DecimalString;
}

export interface PlanProjection {
  readonly kind: "target" | "budget";
  readonly from: { readonly date: string; readonly amount: DecimalString };
  readonly to: { readonly date: string; readonly amount: DecimalString };
}

export interface PlanSeries {
  readonly days: readonly PlanSeriesDay[];
  /** V_t − Dep_t on the last day of each month, and on d for its month. */
  readonly gainPerMonth: readonly {
    readonly month: string;
    readonly date: string;
    readonly gain: DecimalString;
  }[];
  /** Only for an active plan neither reached nor late. */
  readonly projections: readonly PlanProjection[];
}

/** domain.md "Series": from the first linked movement to d (today, or the closing date). */
export function planSeries(input: PlanInput, today: string): PlanSeries {
  const { plan, linked } = input;
  const d = planDay(plan, today);
  const map = books(input);
  const assets = plan.securities.map((x) => bookOf(map, x.assetId));
  let first: string | null = null;
  for (const book of assets) {
    for (const m of book.movements) {
      if (isTrade(m) && linked.has(m.id) && (first === null || m.date < first)) first = m.date;
    }
  }
  const days: PlanSeriesDay[] = [];
  const gainPerMonth: { month: string; date: string; gain: DecimalString }[] = [];
  if (first !== null && first <= d) {
    // Each asset's linked movements and splits are walked once, day by day.
    const state = assets.map((book) => ({ book, i: 0, units: ZERO, deposited: ZERO }));
    for (let day = dayNumber(first); day <= dayNumber(d); day++) {
      const date = dateOf(day);
      let deposited = ZERO;
      let value = ZERO;
      for (const st of state) {
        const list = st.book.movements;
        while (st.i < list.length && (list[st.i] as AssetMovement).date <= date) {
          const m = list[st.i] as AssetMovement;
          if (m.type === "split") st.units = applySplit(st.units, m);
          else if ((m.type === "buy" || m.type === "sell") && linked.has(m.id)) {
            const cash = cashOf(m, st.book.f);
            const n = dec(m.quantity);
            st.units = m.type === "buy" ? st.units.plus(n) : st.units.minus(n);
            st.deposited = m.type === "buy" ? st.deposited.plus(cash) : st.deposited.minus(cash);
          }
          st.i++;
        }
        deposited = deposited.plus(st.deposited);
        if (!st.units.isZero()) {
          const price = st.book.price(date);
          if (price) value = value.plus(st.units.times(price));
        }
      }
      days.push({ date, deposited: s(deposited), value: s(value) });
      if (date === d || date === lastDayOf(monthOf(date))) {
        gainPerMonth.push({ month: monthOf(date), date, gain: s(value.minus(deposited)) });
      }
    }
  }
  const figures = figuresOn(input, d, plan.closedOn !== null);
  const projections: PlanProjection[] = [];
  if (!figures.closed && !figures.reached && !figures.late) {
    const from = { date: d, amount: figures.deposited };
    projections.push({ kind: "target", from, to: { date: plan.targetDate, amount: plan.target } });
    if (figures.thisMonth?.budgetAlone) {
      projections.push({
        kind: "budget",
        from,
        to: { date: plan.targetDate, amount: figures.thisMonth.budgetAlone },
      });
    }
  }
  return { days, gainPerMonth, projections };
}

/**
 * The check on a set of links (domain.md "Changes that touch the links"): the first asset and date
 * at which the plan's units would go below 0 with these links, or null when they never do.
 */
export function negativeUnits(
  assets: readonly PlanAsset[],
  linked: ReadonlySet<PlanId>,
): { assetId: PlanId; date: string } | null {
  let found: { assetId: PlanId; date: string } | null = null;
  const map = books({ plan: EMPTY_PLAN, assets, linked });
  for (const book of map.values()) {
    const { negativeOn } = walk(book, linked, "9999-12-31");
    if (negativeOn !== null && (found === null || negativeOn < found.date)) {
      found = { assetId: book.assetId, date: negativeOn };
    }
  }
  return found;
}

const EMPTY_PLAN: PlanDefinition = {
  target: "1",
  targetDate: "9999-12-31",
  budget: null,
  createdOn: "0000-01-01",
  closedOn: null,
  classes: [],
  securities: [],
};
