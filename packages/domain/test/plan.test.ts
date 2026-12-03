import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { dec } from "../src/decimal.ts";
import {
  monthsToRecord,
  negativeUnits,
  type PlanDefinition,
  type PlanFigures,
  type PlanInput,
  type PlanMonthRecord,
  planFigures,
  planMonths,
  planSeries,
  recordMonth,
} from "../src/plan.ts";
import { computePosition } from "../src/position.ts";
import { unitPricer, valuationSeries } from "../src/series.ts";
import S from "./fixtures/plan.json" with { type: "json" };
import T from "./fixtures/plan-t.json" with { type: "json" };
import {
  type ExampleAsset,
  type ExampleMovement,
  linkedIds,
  p2Assets,
  p2Movements,
  planAssets,
  t1After,
  t1Assets,
  t1Before,
  t1Movements,
  t2,
  t3,
} from "./plan-examples.ts";
import { exampleE, exampleI, exampleJ } from "./series-examples.ts";

/**
 * domain.md "Savings plan (PAC)": Example S, shaped like the user's sheet with invented data (fixtures/plan.json) and Example T,
 * whose expected values (fixtures/plan-t.json) were computed independently from domain.md.
 */

type Exp = { exact: string; display: string };
/** plan-t.json, read as written by the agent that computed it. */
// biome-ignore lint/suspicious/noExplicitAny: a JSON fixture walked field by field
type Fx = any;

/** Equal to 30 decimals: the fixture's divisions keep 50 significant digits, like the engine. */
function same(actual: string | null | undefined, expected: string | Exp | null, label: string) {
  const want = expected !== null && typeof expected === "object" ? expected.exact : expected;
  if (want === null) {
    expect(actual ?? null, label).toBeNull();
    return;
  }
  expect(actual, label).not.toBeNull();
  const diff = dec(actual as string)
    .minus(dec(want))
    .abs();
  expect(diff.lessThan("1e-30"), `${label}: ${actual} ≠ ${want}`).toBe(true);
}

const pct = (v: string | null) => (v === null ? null : dec(v).times(100).toFixed());

/** domain.md notation: "x.yz" rounded half away from zero, "x.yz…" truncated. */
function shown(actual: string | null, expected: string, label: string) {
  expect(actual, label).not.toBeNull();
  const truncated = expected.endsWith("…");
  const text = truncated ? expected.slice(0, -1) : expected;
  const places = text.includes(".") ? (text.split(".")[1] as string).length : 0;
  const value = dec(actual as string).toDecimalPlaces(
    places,
    truncated ? Decimal.ROUND_DOWN : Decimal.ROUND_HALF_UP,
  );
  expect(value.equals(dec(text)), `${label}: ${actual} ≉ ${expected}`).toBe(true);
}

const input = (
  plan: PlanDefinition,
  assets: readonly ExampleAsset[],
  movements: readonly ExampleMovement[],
  linked = linkedIds(movements),
): PlanInput => ({ plan, assets: planAssets(assets, movements), linked });

describe("Example S", () => {
  const ex = S.S;
  const assets = ex.assets.map(
    (a): ExampleAsset => ({
      id: a.id,
      type: a.type as ExampleAsset["type"],
      prices: a.prices as [string, string][],
    }),
  );
  const step = (i: number) => {
    const st = ex.steps[i] as (typeof ex.steps)[number];
    const movements = [...ex.movements, ...st.add] as ExampleMovement[];
    return planFigures(input(ex.plan as PlanDefinition, assets, movements), st.today);
  };

  const check = (f: PlanFigures, e: Record<string, unknown>) => {
    const tm = f.thisMonth;
    const plain: Record<string, string | null | undefined> = {
      deposited: f.deposited,
      value: f.value,
      gain: f.gain,
      gainPct: pct(f.gainPercent),
      progressPct: pct(f.progress),
      left: f.left,
      requiredPerMonth: f.requiredPerMonth,
      capital: f.capital,
      invested: tm?.invested,
      proposed: tm?.proposed,
      margin: tm?.margin,
      budgetAlone: tm?.budgetAlone,
    };
    for (const [k, v] of Object.entries(e)) {
      if (k in plain) shown(plain[k] ?? null, v as string, k);
    }
    if ("monthsLeft" in e) expect(f.monthsLeft).toBe(e.monthsLeft);
    if ("reached" in e) expect(f.reached).toBe(e.reached);
    if ("late" in e) expect(f.late).toBe(e.late);
    for (const [id, want] of Object.entries((e.classes ?? {}) as Record<string, object>)) {
      const c = f.classes.find((x) => x.classId === id);
      const got: Record<string, string | null> = {
        weightPct: pct(c?.weight ?? null),
        differencePct: pct(c?.difference ?? null),
      };
      for (const [k, v] of Object.entries(want)) shown(got[k] ?? null, v as string, `${id}.${k}`);
    }
    for (const [id, want] of Object.entries((e.securities ?? {}) as Record<string, object>)) {
      const x = f.securities.find((y) => y.securityId === id);
      if (!x) throw new Error(id);
      const raw = dec(f.capital)
        .times(dec(x.target))
        .div(dec(x.price as string));
      const got: Record<string, string | null> = {
        units: x.units,
        deposited: x.deposited,
        value: x.value,
        weightPct: pct(x.weight),
        differencePct: pct(x.difference),
        targetUnits: x.targetUnits,
        targetUnitsRaw: raw.toFixed(),
        missing: x.missing,
        progressPct: pct(x.progress),
        bought: x.bought,
        asked: x.asked,
        toBuy: x.toBuy,
        toBuyCost: x.toBuyCost,
      };
      for (const [k, v] of Object.entries(want)) shown(got[k] ?? null, v as string, `${id}.${k}`);
    }
  };

  it("on 2026-12-03 shows the figures of domain.md", () => {
    const f = step(0);
    check(f, ex.steps[0]?.expected as Record<string, unknown>);
    expect(f.thisMonth?.notLinked).toBe(0);
  });

  it("after the buy of 51 Equity, linked, proposes nothing more of it", () => {
    check(step(1), ex.steps[1]?.expected as Record<string, unknown>);
  });

  it("the same buy not linked changes nothing but the count of purchases not linked", () => {
    const before = step(0);
    const after = step(2);
    expect(after.thisMonth?.notLinked).toBe(1);
    // The portfolio holds the 51 units; the plan does not count them.
    expect(after.securities[0]?.held).toBe("566");
    expect({
      ...after,
      thisMonth: { ...after.thisMonth, notLinked: 0 },
      securities: after.securities.map((x) => ({ ...x, held: x.units })),
    }).toEqual({ ...before, date: after.date });
  });
});

/** Compares the engine's figures on a day with a reading of plan-t.json. */
function checkReading(f: PlanFigures, e: Record<string, Fx>, label: string) {
  same(f.deposited, e.Dep, `${label} Dep`);
  same(f.value, e.V, `${label} V`);
  same(f.gain, e.G, `${label} G`);
  same(pct(f.gainPercent), e.G_percent, `${label} G%`);
  same(pct(f.progress), e.progress_uncapped, `${label} progress`);
  expect(f.reached, `${label} reached`).toBe(e.reached);
  same(f.left, e.R, `${label} R`);
  expect(f.monthsLeft, `${label} m`).toBe(e.m);
  expect(f.late, `${label} late`).toBe(e.late);
  same(f.requiredPerMonth, e.required_per_month, `${label} required`);
  same(f.capital, e.C, `${label} C`);
  expect(f.securities.map((x) => x.securityId)).toEqual(Object.keys(e.securities));
  for (const [id, w] of Object.entries(e.securities as Record<string, Fx>)) {
    const x = f.securities.find((y) => y.securityId === id);
    if (!x) throw new Error(id);
    const l = `${label} ${id}`;
    expect(x.retired, `${l} retired`).toBe(w.retired);
    same(pct(x.target), w.t_i, `${l} t`);
    same(x.units, w.q_i, `${l} q`);
    same(x.price, w.p_i, `${l} p`);
    same(x.deposited, w.dep_i, `${l} dep`);
    same(x.value, w.V_i, `${l} V`);
    same(x.held, w.portfolio_quantity, `${l} held`);
    expect(x.noPrice, `${l} no price`).toBe(w.flag_no_price);
    expect(x.moreThanHeld, `${l} more than held`).toBe(w.flag_more_units_than_portfolio);
    same(x.targetUnits, w.Q_i, `${l} Q`);
    same(x.missing, w.M_i, `${l} M`);
    same(pct(x.progress), w.progress, `${l} progress`);
    same(pct(x.weight), w.current_weight, `${l} weight`);
    same(pct(x.difference), w.difference_points, `${l} difference`);
    if ("A_i" in w) {
      same(x.bought, w.b_i, `${l} b`);
      same(x.asked, w.A_i, `${l} A`);
      same(x.askedAmount, w.A_i_amount, `${l} A amount`);
      same(x.toBuy, w.N_i, `${l} N`);
      same(x.toBuyCost, w.N_i_cost, `${l} N cost`);
    }
  }
  for (const [name, w] of Object.entries(e.classes as Record<string, Fx>)) {
    const c = f.classes.find((y) => y.name === name);
    if (!c) throw new Error(name);
    const l = `${label} class ${name}`;
    same(c.deposited, w.dep, `${l} dep`);
    same(c.value, w.V, `${l} V`);
    same(c.gain, w.G, `${l} G`);
    same(pct(c.weight), w.current_weight, `${l} weight`);
    same(pct(c.target), w.target, `${l} target`);
    same(pct(c.difference), w.difference_points, `${l} difference`);
    if ("proposed" in w) same(c.proposed, w.proposed, `${l} proposed`);
  }
  if (e.this_month) {
    const tm = f.thisMonth;
    if (!tm) throw new Error(`${label} this month`);
    same(tm.invested, e.this_month.I, `${label} I`);
    same(tm.proposed, e.this_month.proposed, `${label} proposed`);
    same(tm.margin, e.this_month.margin_on_budget, `${label} margin`);
    same(tm.budgetAlone, e.this_month.deposits_at_target_with_budget_alone, `${label} budget`);
    expect(tm.notLinked, `${label} not linked`).toBe(e.this_month.purchases_not_linked);
  } else {
    expect(f.thisMonth).toBeNull();
  }
}

/** A recorded month of plan-t.json against the record the engine writes. */
function checkRecord(rows: readonly PlanMonthRecord[], e: Record<string, Fx>, label: string) {
  expect(rows.map((r) => r.assetId)).toEqual(e.rows.map((r: Fx) => r.asset));
  for (const w of e.rows) {
    const r = rows.find((x) => x.assetId === w.asset);
    if (!r) throw new Error(w.asset);
    expect(r.className, `${label} ${w.asset} class`).toBe(w.cls);
    same(r.askedUnits, w.A_i, `${label} ${w.asset} A`);
    same(r.price, w.p_i, `${label} ${w.asset} p`);
    same(r.askedAmount, w.asked_amount, `${label} ${w.asset} amount`);
  }
}

function checkMonths(
  months: ReturnType<typeof planMonths>,
  expected: Record<string, Record<string, Fx>>,
  label: string,
) {
  const byMonth = new Map(Object.entries(expected).map(([k, v]) => [k.slice(0, 7), v]));
  expect(months.map((m) => m.month)).toEqual([...byMonth.keys()]);
  for (const m of months) {
    const e = byMonth.get(m.month) as Record<string, Fx>;
    const l = `${label} ${m.month}`;
    expect(m.fullyBought, `${l} fully bought`).toBe(e.fully_bought);
    expect(m.kind, `${l} kind`).toBe(e.live ? "live" : e.rows[0]?.A_i ? "recorded" : "before");
    expect(m.rows.map((r) => r.assetId)).toEqual(e.rows.map((r: Fx) => r.asset));
    for (const w of e.rows) {
      const r = m.rows.find((x) => x.assetId === w.asset);
      if (!r) throw new Error(w.asset);
      same(r.bought, w.bought_units, `${l} ${w.asset} bought`);
      same(r.boughtCost, w.bought_cost, `${l} ${w.asset} cost`);
      if ("A_i" in w) {
        same(r.asked, w.A_i, `${l} ${w.asset} A`);
        same(r.price, w.p_i, `${l} ${w.asset} p`);
        same(r.askedAmount, w.asked_amount, `${l} ${w.asset} amount`);
        expect(r.className, `${l} ${w.asset} shown under`).toBe(w.shown_under_class ?? w.cls);
      } else {
        expect(r.asked).toBeNull();
      }
    }
  }
}

function checkSeries(series: ReturnType<typeof planSeries>, e: Record<string, Fx>, label: string) {
  const days = Object.entries(e.series_full_daily as Record<string, [string, string]>);
  expect(series.days.map((d) => d.date)).toEqual(days.map(([d]) => d));
  for (const [i, [date, [dep, value]]] of days.entries()) {
    same(series.days[i]?.deposited, dep, `${label} Dep ${date}`);
    same(series.days[i]?.value, value, `${label} V ${date}`);
  }
  const gains = Object.entries(e.gain_per_month as Record<string, { on: string; gain: Exp }>);
  expect(series.gainPerMonth.map((g) => [g.month, g.date])).toEqual(
    gains.map(([m, g]) => [m, g.on]),
  );
  for (const [i, [m, g]] of gains.entries()) {
    same(series.gainPerMonth[i]?.gain, g.gain, `${label} gain ${m}`);
  }
}

describe("Example T1 — late plan, splits, linked sell, USD, fractional, retired and removed", () => {
  const e = T.T1 as Record<string, Fx>;
  const before = input(t1Before, t1Assets, t1Movements);
  const after = input(t1After, t1Assets, t1Movements);
  const october = recordMonth(before, "2026-10");
  const november = recordMonth(after, "2026-11");
  // V is removed on 2026-11-10 with its rows of the record.
  const records = [...october.filter((r) => r.assetId !== "V"), ...november];

  it("on 2026-11-02: numbers, purchases of the month, projections", () => {
    const r = e["2026-11-02"];
    checkReading(planFigures(before, "2026-11-02"), r, "11-02");
    const series = planSeries(before, "2026-11-02");
    expect(
      series.projections.map((p) => [p.kind, p.from.date, p.from.amount, p.to.date, p.to.amount]),
    ).toEqual(r.projections.map((p: Fx) => [p.kind, ...p.from, ...p.to]));
    expect({ reached: false, late: false }).toEqual({
      reached: r.state.reached,
      late: r.state.late,
    });
  });

  it("records October as at its last day, with the plan of then", () => {
    const e10 = e["2026-11-02"].october_record_written_this_day;
    checkRecord(october, e10, "October");
    const months = planMonths(before, october, "2026-11-02");
    const oct = months.find((m) => m.month === "2026-10");
    expect(oct?.fullyBought).toBe(e10.fully_bought);
    for (const w of e10.rows) {
      const r = oct?.rows.find((x) => x.assetId === w.asset);
      same(r?.bought, w.bought_units, `October ${w.asset} bought`);
      same(r?.boughtCost, w.bought_cost, `October ${w.asset} cost`);
    }
  });

  it("records November with W retired and V removed", () => {
    checkRecord(november, e["2026-12-10"].month_by_month["2026-11"], "November");
  });

  it("on 2026-12-10: late, numbers, purchases of the month", () => {
    const r = e["2026-12-10"];
    const f = planFigures(after, "2026-12-10");
    checkReading(f, r, "12-10");
    expect(f.closed).toBe(r.state.closed);
  });

  it("month by month, October as shown after V's removal under the class's new name", () => {
    const mm = { ...e["2026-12-10"].month_by_month };
    delete mm["2026-10_as_recorded_2026-11-02"];
    checkMonths(planMonths(after, records, "2026-12-10"), mm, "T1");
  });

  it("series, gain per month, no projection when late", () => {
    const series = planSeries(after, "2026-12-10");
    checkSeries(series, e["2026-12-10"], "T1");
    expect(series.projections).toEqual([]);
    expect(e["2026-12-10"].projections).toBeNull();
  });

  it("checks the units of a set of links", () => {
    const checks = e["2026-12-10"].unlink_checks as Record<string, Fx>;
    const linked = linkedIds(t1Movements);
    const without = (...ids: string[]) => new Set([...linked].filter((id) => !ids.includes(id)));
    const sets = [without("x3"), without("x3", "x4"), without("x3", "x4", "x6")];
    for (const [i, [name, want]] of Object.entries(checks).entries()) {
      const got = negativeUnits(after.assets, sets[i] as Set<string>);
      expect(got === null, name).toBe(want.accepted);
      expect(got?.date ?? null, name).toBe(want.negative_units_on);
    }
    expect(negativeUnits(after.assets, linked)).toBeNull();
  });
});

describe("Example T2 and T3 — a reached plan and a closed one on the same movement", () => {
  const e3 = T.T3["2026-12-10"] as Record<string, Fx>;
  const e2 = T.T2["2026-12-10"] as Record<string, Fx>;
  const in3 = input(t3, p2Assets, p2Movements, new Set(["r1"]));
  const in2 = input(t2, p2Assets, p2Movements, new Set(["r1", "r2"]));

  it("T3, closed, read on 2026-12-10 shows its state on the closing date", () => {
    const f = planFigures(in3, "2026-12-10");
    expect(f.date).toBe(e3.d);
    checkReading(f, e3, "T3");
    expect(f.closed).toBe(true);
    const records = [...recordMonth(in3, "2026-10"), ...recordMonth(in3, "2026-11")];
    checkMonths(planMonths(in3, records, "2026-12-10"), e3.month_by_month, "T3");
    const series = planSeries(in3, "2026-12-10");
    checkSeries(series, e3, "T3");
    expect(series.projections).toEqual([]);
    expect(monthsToRecord(t3, "2026-11", "2026-12-10")).toEqual([]);
  });

  it("T2, reached, proposes nothing", () => {
    const f = planFigures(in2, "2026-12-10");
    checkReading(f, e2, "T2");
    expect(f.reached && !f.late && !f.closed).toBe(true);
    const records = recordMonth(in2, "2026-11");
    checkRecord(records, e2.month_by_month["2026-11"], "T2 November");
    checkMonths(planMonths(in2, records, "2026-12-10"), e2.month_by_month, "T2");
    const series = planSeries(in2, "2026-12-10");
    checkSeries(series, e2, "T2");
    expect(series.projections).toEqual([]);
  });
});

describe("plan engine", () => {
  it("prices a unit as the valuation series does", () => {
    for (const positions of [exampleE, exampleI, exampleJ]) {
      for (const p of positions) {
        const price = unitPricer(p);
        for (const day of valuationSeries([p], "2025-06-14")) {
          const held = p.movements.filter((m) => m.date <= day.date);
          const q = dec(computePosition(p.type, held).state.quantity);
          const unit = price(day.date);
          const value = q.isZero() || !unit ? dec("0") : q.times(unit);
          expect(value.minus(day.value).abs().lessThan("1e-30"), day.date).toBe(true);
        }
      }
    }
  });

  it("flags a security without a price and proposes nothing for it", () => {
    const plan: PlanDefinition = { ...t2, createdOn: "2026-09-01" };
    const f = planFigures(
      input(plan, [{ id: "R", type: "etf", prices: [] }], [], new Set()),
      "2026-09-15",
    );
    const [r] = f.securities;
    expect(r).toMatchObject({ noPrice: true, price: null, targetUnits: "0", asked: "0" });
  });

  it("refuses nothing: sums off 100% and a negative plan still compute", () => {
    const plan: PlanDefinition = {
      ...t2,
      classes: [{ id: "A", name: "A", weight: "70", retired: false }],
      securities: [
        { id: "R", classId: "A", assetId: "R", share: "50", fractional: false, retired: false },
      ],
    };
    const movements: ExampleMovement[] = [
      {
        id: "s",
        asset: "R",
        type: "sell",
        date: "2026-11-03",
        quantity: "2",
        price: "102",
        linked: true,
      },
      { id: "b", asset: "R", type: "buy", date: "2026-11-02", quantity: "5", price: "103" },
    ];
    const f = planFigures(input(plan, p2Assets, movements), "2026-12-10");
    expect(f.securities[0]?.units).toBe("-2");
    expect(f.securities[0]?.target).toBe("0.35");
    expect(negativeUnits(planAssets(p2Assets, movements), new Set(["s"]))).toEqual({
      assetId: "R",
      date: "2026-11-03",
    });
  });

  it("lists the ended months not recorded yet", () => {
    expect(monthsToRecord(t2, null, "2026-11-30")).toEqual([]);
    expect(monthsToRecord(t2, null, "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(monthsToRecord(t2, "2026-12", "2027-02-01")).toEqual(["2027-01"]);
  });
});
