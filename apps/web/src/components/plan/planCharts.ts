import {
  type DecimalString,
  dateOf,
  dayNumber,
  dec,
  lastDayOf,
  monthOf,
  toDecimalString,
} from "@broke/domain";
import type { Plan, PlanMonth, PlanSeries } from "../../planQueries.ts";

/**
 * What the plan's charts and month by month draw (design.md "Charts": deposited and value, month
 * by month), from the API's answers. Amounts stay decimal strings: they are shown as text; the
 * charts turn them into numbers only to place pixels.
 */

/** One point of "Versato e valore": a day up to today, or a date of the projection after it. */
export interface SeriesPoint {
  readonly date: string;
  readonly day: number;
  /** Up to today (the closing date): V_t and Dep_t. */
  readonly value: DecimalString | null;
  readonly deposited: DecimalString | null;
  /** After today: the deposits projected to the target, and with the budget alone. */
  readonly target: DecimalString | null;
  readonly budget: DecimalString | null;
}

/** Along the straight line from `from` to `to`, on `date` (a display estimate, to the cent). */
function along(p: PlanSeries["projections"][number], date: string): DecimalString {
  const span = dayNumber(p.to.date) - dayNumber(p.from.date);
  if (span <= 0 || date >= p.to.date) return p.to.amount;
  const part = dec(String(dayNumber(date) - dayNumber(p.from.date))).dividedBy(String(span));
  const amount = dec(p.from.amount).plus(dec(p.to.amount).minus(dec(p.from.amount)).times(part));
  return toDecimalString(amount.toDecimalPlaces(2));
}

/**
 * The days of the series, then the projection: one point at each month's end after today and one
 * on the target date. Without a projection (reached, late, closed) the chart stops at today.
 */
export function seriesPoints(series: PlanSeries): SeriesPoint[] {
  const out: SeriesPoint[] = series.days.map((d) => ({
    date: d.date,
    day: dayNumber(d.date),
    value: d.value,
    deposited: d.deposited,
    target: null,
    budget: null,
  }));
  const target = series.projections.find((p) => p.kind === "target");
  if (!target) return out;
  const budget = series.projections.find((p) => p.kind === "budget") ?? null;
  const dates: string[] = [];
  for (let month = monthOf(target.from.date); ; ) {
    const end = lastDayOf(month);
    if (end >= target.to.date) break;
    if (end > target.from.date) dates.push(end);
    month = monthOf(dateOf(dayNumber(end) + 1));
  }
  if (target.to.date > target.from.date) dates.push(target.to.date);
  for (const date of dates) {
    out.push({
      date,
      day: dayNumber(date),
      value: null,
      deposited: null,
      target: along(target, date),
      budget: budget ? along(budget, date) : null,
    });
  }
  return out;
}

/** A class of the plan in month by month: its stack in the bars and its colour. */
export interface MonthClass {
  readonly key: string;
  readonly name: string;
  readonly color: string;
  readonly retired: boolean;
}

export interface MonthStack {
  readonly cls: MonthClass;
  /** Sum of A_i · p_i of its securities; null when the month asked nothing of them. */
  readonly asked: DecimalString | null;
  readonly bought: DecimalString;
}

export interface MonthBar {
  readonly month: string;
  readonly kind: PlanMonth["kind"];
  readonly fullyBought: boolean | null;
  readonly asked: DecimalString | null;
  readonly bought: DecimalString;
  /** In the order of the plan's classes. */
  readonly stacks: readonly MonthStack[];
}

type Row = PlanMonth["rows"][number];

/** A row's class: by id while the class exists, by its name then once removed. */
const classKey = (row: Row) =>
  row.classId !== null ? `c${row.classId}` : `n${row.className ?? ""}`;

/** The classes of every month, the plan's first (active, then retired), the removed ones after. */
export function monthClasses(plan: Plan, months: readonly PlanMonth[]): MonthClass[] {
  const ordered = [
    ...plan.classes.filter((c) => !c.retired),
    ...plan.classes.filter((c) => c.retired),
  ];
  const list: { key: string; name: string; retired: boolean }[] = ordered.map((c) => ({
    key: `c${c.id}`,
    name: c.name,
    retired: c.retired,
  }));
  for (const m of months) {
    for (const r of m.rows) {
      const key = classKey(r);
      if (!list.some((c) => c.key === key)) {
        list.push({ key, name: r.className ?? "—", retired: true });
      }
    }
  }
  // Six series colours: more classes share the last one, as the allocation's groups do.
  return list.map((c, i) => ({ ...c, color: `var(--series-${Math.min(i, 5) + 1})` }));
}

const add = (a: DecimalString, b: DecimalString | null) =>
  b === null ? a : toDecimalString(dec(a).plus(dec(b)));

/** The bars of month by month, one per month, oldest first. */
export function monthBars(
  months: readonly PlanMonth[],
  classes: readonly MonthClass[],
): MonthBar[] {
  return months.map((m) => {
    const stacks = classes.map((cls) => {
      const rows = m.rows.filter((r) => classKey(r) === cls.key);
      const asked = rows.some((r) => r.askedAmount !== null)
        ? rows.reduce((total, r) => add(total, r.askedAmount), "0")
        : null;
      return { cls, asked, bought: rows.reduce((total, r) => add(total, r.boughtCost), "0") };
    });
    const asked = m.kind === "before" ? null : stacks.reduce((t, s) => add(t, s.asked), "0");
    return {
      month: m.month,
      kind: m.kind,
      fullyBought: m.fullyBought,
      asked,
      bought: stacks.reduce((t, s) => add(t, s.bought), "0"),
      stacks: stacks.filter((s) => s.asked !== null || !dec(s.bought).isZero()),
    };
  });
}

/** A month's cell for a security: units, or amounts for a fractional security. */
export interface MonthCell {
  readonly bought: DecimalString;
  /** Null when the month asked nothing of it (before the plan, or not yet in it). */
  readonly asked: DecimalString | null;
  readonly amounts: boolean;
}

export function monthCell(
  month: PlanMonth,
  security: Plan["securities"][number],
): MonthCell | null {
  const row = month.rows.find((r) => r.assetId === security.assetId);
  if (!row) return null;
  return security.fractional
    ? { bought: row.boughtCost, asked: row.askedAmount, amounts: true }
    : { bought: row.bought, asked: row.asked, amounts: false };
}

/** The plan's securities as columns: by class in the plan's order, retired ones last. */
export function monthColumns(plan: Plan): Plan["securities"] {
  const order = new Map(
    [...plan.classes.filter((c) => !c.retired), ...plan.classes.filter((c) => c.retired)].map(
      (c, i) => [c.id, i],
    ),
  );
  const rank = (s: Plan["securities"][number]) => (s.retired ? 1 : 0);
  return plan.securities
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) =>
        (order.get(a.s.classId) ?? 0) - (order.get(b.s.classId) ?? 0) ||
        rank(a.s) - rank(b.s) ||
        a.i - b.i,
    )
    .map(({ s }) => s);
}
