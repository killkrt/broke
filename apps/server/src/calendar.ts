import {
  type CalendarKind,
  calendarEvents,
  dec,
  expectedIncome,
  incomeByMonth,
  incomeByYear,
  maturitiesByYear,
  round,
  toDecimalString,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { valuePositions } from "./overview.ts";
import { toMovements } from "./positions.ts";
import { romeDate } from "./prices/time.ts";
import { ownerMovements, tradeRatesNow } from "./valuation.ts";

export interface CalendarRow {
  readonly date: string;
  readonly kind: CalendarKind;
  readonly assetId: number;
  readonly name: string;
  readonly ticker: string | null;
  readonly gross: string;
  readonly withheld: string;
  readonly net: string;
  readonly estimate: boolean;
}

const KIND_ORDER: Readonly<Record<CalendarKind, number>> = {
  coupon: 0,
  dividend: 1,
  redemption: 2,
};

/** Upcoming receipts and income per year, of one portfolio or of all (domain.md "Calendar"). */
export async function calendarOf(
  db: Db,
  ownerId: number,
  portfolioId: number | null,
  today: string = romeDate(new Date()),
) {
  const everything = await ownerMovements(db, ownerId);
  const all =
    portfolioId === null ? everything : everything.filter((r) => r.portfolio_id === portfolioId);
  const rows = all.filter((r) => r.asset_id !== null && r.type !== "tax");
  const valued = await valuePositions(db, ownerId, rows, everything, today);
  const currencyOf = new Map(rows.map((r) => [r.id as number, r.currency]));
  const rates = await tradeRatesNow(db, everything);

  // In the Total, the same event of two portfolios is one row.
  const events = new Map<string, CalendarRow>();
  for (const v of valued) {
    const list = calendarEvents(
      {
        type: v.asset.type,
        taxClass: v.asset.taxClass,
        movements: v.movements,
        bond: v.asset.bond,
        fxRate: v.fxRate,
        rateOf: (m) => rates(currencyOf.get(Number(m.id)) ?? "EUR"),
      },
      today,
    );
    for (const e of list) {
      const key = `${e.date}|${e.kind}|${v.asset.id}`;
      const seen = events.get(key);
      const plus = (a: string, b: string | undefined) =>
        toDecimalString(dec(a).plus(dec(b ?? "0")));
      events.set(key, {
        ...e,
        assetId: v.asset.id,
        name: v.asset.name,
        ticker: v.asset.ticker,
        gross: plus(e.gross, seen?.gross),
        withheld: plus(e.withheld, seen?.withheld),
        net: plus(e.net, seen?.net),
      });
    }
  }
  const sorted = [...events.values()].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.name.localeCompare(b.name, "it"),
  );
  const movements = toMovements(rows);
  const months = rows.length === 0 ? [] : incomeByMonth(movements, sorted, today);
  const total = (pick: (v: (typeof valued)[number]) => string) =>
    toDecimalString(valued.reduce((a, v) => a.plus(dec(pick(v))), dec("0")));
  const expected = expectedIncome(
    sorted,
    total((v) => v.state.totalCost),
    total((v) => v.valuation.value),
  );
  return {
    today,
    receipts: sorted.filter((e) => e.kind !== "redemption"),
    redemptions: sorted.filter((e) => e.kind === "redemption"),
    years: rows.length === 0 ? [] : incomeByYear(movements, Number(today.slice(0, 4))).reverse(),
    months,
    /** Received in the twelve months up to today's. */
    received: toDecimalString(
      months.reduce((a, m) => a.plus(dec(m.dividends)).plus(dec(m.coupons)), dec("0")),
    ),
    expected: expected.total,
    yieldOnCost: expected.onCost && round(expected.onCost, 6),
    yieldOnValue: expected.onValue && round(expected.onValue, 6),
    maturities: maturitiesByYear(sorted),
  };
}
