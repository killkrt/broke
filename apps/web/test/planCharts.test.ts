import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { cellText, PlanMonthsCard } from "../src/components/plan/PlanMonthsCard.tsx";
import {
  monthBars,
  monthCell,
  monthClasses,
  monthColumns,
  seriesPoints,
} from "../src/components/plan/planCharts.ts";
import { setFormatLanguage } from "../src/format.ts";
import i18n from "../src/i18n/index.ts";
import type { Plan, PlanMonth, PlanSeries } from "../src/planQueries.ts";
import { planKeys } from "../src/planQueries.ts";
import exampleS from "./fixtures/plan-s.json" with { type: "json" };

/**
 * Month by month and the series of the plan's charts on Example S (domain.md): the plan created on
 * 2026-12-03, the buys before it shown as bought only, December live.
 */

const plan = exampleS as Plan;
const clone = (): Plan => structuredClone(plan);

const row = (
  assetId: number,
  classId: number | null,
  bought: string,
  boughtCost: string,
  asked: [string, string, string] | null = null,
  className: string | null = null,
) => ({
  assetId,
  classId,
  className: className ?? (classId === null ? null : (plan.classes[classId - 1]?.name ?? null)),
  asked: asked?.[0] ?? null,
  price: asked?.[1] ?? null,
  askedAmount: asked?.[2] ?? null,
  bought,
  boughtCost,
});

const months: PlanMonth[] = [
  { month: "2025-07", kind: "before", fullyBought: null, rows: [row(2, 2, "10", "523")] },
  { month: "2025-10", kind: "before", fullyBought: null, rows: [row(2, 2, "12", "661.2")] },
  {
    month: "2026-11",
    kind: "before",
    fullyBought: null,
    rows: [row(1, 1, "55", "1322.75"), row(2, 2, "20", "1204")],
  },
  {
    month: "2026-12",
    kind: "live",
    fullyBought: false,
    rows: [
      row(1, 1, "0", "0", ["51", "24.5", "1249.5"]),
      row(2, 2, "0", "0", ["0", "61.8", "0"]),
      row(3, 3, "0", "0", ["23", "5.12", "117.76"]),
      row(4, 3, "0", "0", ["0", "98.4", "0"]),
    ],
  },
];

const series: PlanSeries = {
  days: [
    { date: "2026-12-01", deposited: "21322.4", value: "22380" },
    { date: "2026-12-02", deposited: "21322.4", value: "22395" },
    { date: "2026-12-03", deposited: "21322.4", value: "22409.5" },
  ],
  gainPerMonth: [{ month: "2026-12", date: "2026-12-03", gain: "1087.1" }],
  projections: [
    {
      kind: "target",
      from: { date: "2026-12-03", amount: "21322.4" },
      to: { date: "2027-12-31", amount: "40000" },
    },
    {
      kind: "budget",
      from: { date: "2026-12-03", amount: "21322.4" },
      to: { date: "2027-12-31", amount: "39522.4" },
    },
  ],
};

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/[  ]/g, " ")
    .replace(/\s+/g, " ");
}

function renderMonths(p: Plan, list: PlanMonth[]): string {
  const client = new QueryClient();
  client.setQueryData(planKeys.months(p.id), list);
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, null, createElement(PlanMonthsCard, { plan: p })),
    ),
  );
}

afterEach(async () => {
  await i18n.changeLanguage("it");
  setFormatLanguage("it");
});

describe("deposited and value (Example S)", () => {
  it("runs the days to today, then the projection a month at a time to the target date", () => {
    const points = seriesPoints(series);
    expect(points.slice(0, 3).map((p) => p.value)).toEqual(["22380", "22395", "22409.5"]);
    const future = points.slice(3);
    expect(future.map((p) => p.date)).toEqual([
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
      "2027-06-30",
      "2027-07-31",
      "2027-08-31",
      "2027-09-30",
      "2027-10-31",
      "2027-11-30",
      "2027-12-31",
    ]);
    expect(future.at(-1)).toMatchObject({ target: "40000", budget: "39522.4", value: null });
    // 28 of the 393 days from 3 December 2026 to 31 December 2027.
    expect(future[0]?.target).toBe("22653.12");
    expect(future.every((p) => p.deposited === null)).toBe(true);
  });

  it("stops at today without a projection (reached, late or closed)", () => {
    const points = seriesPoints({ ...series, projections: [] });
    expect(points.map((p) => p.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(seriesPoints({ days: [], gainPerMonth: [], projections: [] })).toEqual([]);
  });
});

describe("month by month (Example S)", () => {
  it("stacks each month by class, asked and bought, in the plan's order", () => {
    const classes = monthClasses(plan, months);
    expect(classes.map((c) => [c.name, c.color])).toEqual([
      ["Azioni", "var(--series-1)"],
      ["Commodities", "var(--series-2)"],
      ["Bond", "var(--series-3)"],
    ]);
    const bars = monthBars(months, classes);
    const december = bars.at(-1);
    expect(december).toMatchObject({ kind: "live", asked: "1367.26", bought: "0" });
    expect(december?.stacks.map((s) => [s.cls.name, s.asked, s.bought])).toEqual([
      ["Azioni", "1249.5", "0"],
      ["Commodities", "0", "0"],
      ["Bond", "117.76", "0"],
    ]);
    // Before the plan: bought only, and only the classes that bought.
    expect(bars[2]).toMatchObject({ asked: null, bought: "2526.75", fullyBought: null });
    expect(bars[2]?.stacks.map((s) => [s.cls.name, s.asked, s.bought])).toEqual([
      ["Azioni", null, "1322.75"],
      ["Commodities", null, "1204"],
    ]);
  });

  it("keeps a removed class by its name then, after the plan's classes", () => {
    const removed: PlanMonth = {
      month: "2026-10",
      kind: "recorded",
      fullyBought: true,
      rows: [row(1, null, "1", "10", ["1", "10", "10"], "Oro")],
    };
    const classes = monthClasses(plan, [removed]);
    expect(classes.at(-1)).toMatchObject({ name: "Oro", retired: true, color: "var(--series-4)" });
    expect(monthBars([removed], classes)[0]?.stacks.map((s) => s.cls.name)).toEqual(["Oro"]);
  });

  it("writes cells as bought / asked, in units or in euro for a fractional security", () => {
    const [equity, gold] = plan.securities;
    if (!equity || !gold) throw new Error("fixture");
    expect(cellText(monthCell(months[3] as PlanMonth, equity))).toBe("0 / 51");
    expect(cellText(monthCell(months[2] as PlanMonth, gold))).toBe("20");
    expect(cellText(monthCell(months[0] as PlanMonth, equity))).toBe("—");
    const fractional = { ...equity, fractional: true };
    expect(cellText(monthCell(months[3] as PlanMonth, fractional)).replace(/\s/g, " ")).toBe(
      "0,00 € / 1.249,50 €",
    );
  });

  it("puts retired securities last in their class", () => {
    const p = clone();
    (p.securities[2] as Plan["securities"][number]).retired = true;
    expect(monthColumns(p).map((s) => s.ticker)).toEqual(["EQTY", "GOLD", "INFL", "AGGB"]);
  });

  it("lists the months newest first, with the classes over their securities", () => {
    const out = text(renderMonths(plan, months));
    expect(out).toContain("Mese per mese");
    expect(out).toContain("Azioni Commodities Bond");
    expect(out).toContain("EQTY GOLD AGGB INFL");
    expect(out.indexOf("dicembre 2026 · in corso")).toBeLessThan(out.indexOf("novembre 2026"));
    expect(out).toContain("dicembre 2026 · in corso 0 / 51 0 / 0 0 / 23 0 / 0 0,00 € / 1.367,26 €");
    expect(out).toContain("novembre 2026 55 20 — — 2.526,75 €");
    // The rows that open, for iPhone and iPad portrait.
    expect(out).toContain("Comprati 2.526,75 € (prima del piano)");
    expect(out).toContain("Comprati 0,00 € di 1.367,26 €");
  });

  it("leaves out of the table the months before the plan without a buy", () => {
    const empty: PlanMonth = { month: "2025-08", kind: "before", fullyBought: null, rows: [] };
    const out = text(renderMonths(plan, [...months.slice(0, 2), empty, ...months.slice(2)]));
    expect(out).toContain("ottobre 2025");
    expect(out).not.toContain("agosto 2025");
  });

  it("marks the months fully bought", () => {
    const done = structuredClone(months);
    const last = done[3] as PlanMonth;
    Object.assign(last, { kind: "recorded", fullyBought: true });
    const html = renderMonths(plan, done);
    expect(html.match(/class="plan-done"/g)).toHaveLength(2);
    expect(text(html)).toContain("Mese completato");
  });

  it("in English", async () => {
    await i18n.changeLanguage("en");
    setFormatLanguage("en");
    const out = text(renderMonths(plan, months));
    expect(out).toContain("Month by month");
    expect(out).toContain("December 2026 · in progress");
    expect(out).toContain("Bought €0.00 of €1,367.26");
  });
});
