import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { positionsMap, priceChart } from "../src/charts.ts";
import { type DecimalString, dec, round } from "../src/decimal.ts";
import { valuationSeries } from "../src/series.ts";
import { exampleQ, exampleU } from "./series-examples.ts";

/** Golden values computed independently from domain.md (Examples U, N continued, Q). */
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const golden = load("charts");
const statistics = load("statistics");
const at10 = (v: DecimalString | null) => (v === null ? null : round(v, 10));
const shown = (chart: ReturnType<typeof priceChart>) => ({
  points: chart?.points.map((p) => ({ ...p, price: at10(p.price), average: at10(p.average) })),
  trades: chart?.trades.map((t) => ({
    ...t,
    quantity: at10(t.quantity),
    price: at10(t.price),
  })),
});

describe("price and purchases of a security", () => {
  it("Example U: a split, trades in USD, units of today", () => {
    expect(shown(priceChart([exampleU], null, "2025-11-29", "2025-11-29"))).toEqual(golden.U);
  });

  it("ETF A of Example Q: closes, the average cost steps at each purchase", () => {
    expect(shown(priceChart([exampleQ.A], null, "2026-02-06", "2026-02-06"))).toEqual(golden.A);
  });

  it("a horizon starting later begins on its first day and keeps only its trades", () => {
    const chart = priceChart([exampleQ.A], "2026-01-07", "2026-02-06", "2026-02-06");
    expect(chart?.points[0]).toMatchObject({ date: "2026-01-07", price: "96" });
    expect(chart?.trades.map((t) => t.date)).toEqual(["2026-01-28"]);
    expect(priceChart([exampleQ.A], "2026-02-06", "2026-02-06", "2026-02-06")).toBeNull();
    expect(priceChart([], null, "2026-02-06", "2026-02-06")).toBeNull();
    expect(priceChart([exampleQ.A], null, "2025-12-01", "2026-02-06")).toBeNull();
  });

  it("the same security in two portfolios: quantities and costs are summed", () => {
    const other = {
      ...exampleQ.A,
      movements: [
        {
          id: "other",
          type: "buy" as const,
          date: "2026-01-12",
          quantity: "15",
          price: "90",
          fees: "0",
          fxRate: "1",
        },
      ],
    };
    const chart = priceChart([exampleQ.A, other], null, "2026-02-06", "2026-02-06");
    const on = (date: string) => chart?.points.find((p) => p.date === date)?.average;
    expect(at10(on("2026-01-11") ?? null)).toBe("98.8666666667");
    // (1 483 + 1 350) / 30
    expect(at10(on("2026-01-12") ?? null)).toBe("94.4333333333");
    expect(chart?.trades).toHaveLength(4);
  });

  it("a split recorded only in another portfolio: the closed position is in today's units too", () => {
    const buy = (id: string, date: string, quantity: string, price: string) => ({
      id,
      type: "buy" as const,
      date,
      quantity,
      price,
      fees: "0",
      fxRate: "1",
    });
    const split = {
      id: "s",
      type: "split" as const,
      date: "2025-03-03",
      splitNew: "2",
      splitOld: "1",
    };
    const closes = [
      { date: "2024-01-02", price: "100" },
      { date: "2024-06-03", price: "110" },
      { date: "2025-03-03", price: "56" },
    ];
    const base = { type: "stock" as const, prices: closes, restatable: false, rates: null };
    const b = [buy("b1", "2024-09-02", "5", "110"), split];
    // Portfolio A sold everything before the split: it holds nothing to split, B records it.
    const a = {
      ...base,
      movements: [
        buy("a1", "2024-01-02", "10", "100"),
        { ...buy("a2", "2024-06-03", "10", "110"), type: "sell" as const },
      ],
      otherSplits: [split],
      tradePrices: [],
      tradeRates: [],
    };
    const other = { ...base, movements: b, tradePrices: [], tradeRates: [] };
    const alone = priceChart([a], null, "2025-03-10", "2025-03-10");
    expect(alone?.points[0]).toMatchObject({ date: "2024-01-02", price: "50", average: "50" });
    expect(alone?.trades).toEqual([
      { date: "2024-01-02", type: "buy", quantity: "20", price: "50" },
      { date: "2024-06-03", type: "sell", quantity: "20", price: "55" },
    ]);
    const total = priceChart([a, other], null, "2025-03-10", "2025-03-10");
    expect(total?.trades.map((t) => [t.quantity, t.price])).toEqual([
      ["20", "50"],
      ["20", "55"],
      ["10", "55"],
    ]);
    expect(total?.points.at(-1)).toMatchObject({ price: "56", average: "55" });
  });

  it("no average while nothing is held", () => {
    const closed = {
      ...exampleQ.A,
      movements: [
        ...exampleQ.A.movements,
        {
          id: "close",
          type: "sell" as const,
          date: "2026-02-02",
          quantity: "9",
          price: "102",
          fees: "0",
          fxRate: "1",
        },
      ],
    };
    const chart = priceChart([closed], null, "2026-02-06", "2026-02-06");
    expect(chart?.points.find((p) => p.date === "2026-02-01")?.average).not.toBeNull();
    expect(chart?.points.find((p) => p.date === "2026-02-02")?.average).toBeNull();
    expect(chart?.points.at(-1)).toMatchObject({ price: "105", average: null });
  });
});

describe("positions map", () => {
  const TODAY = "2026-02-06";
  const positions = (["A", "B"] as const).map((name) => ({
    security: name,
    days: valuationSeries([exampleQ[name]], TODAY),
  }));

  for (const [name, start] of [
    ["max", null],
    ["custom", "2026-01-09"],
  ] as const) {
    it(`Example Q, ${name}: the return and contribution of Statistics "Securities"`, () => {
      const cells = positionsMap(positions, start, TODAY);
      expect(cells.map((c) => c.security)).toEqual(["B", "A"]);
      const want = statistics.horizons[name].securities as {
        name: string;
        contribution: string;
        twr: string;
        value: string;
      }[];
      for (const c of cells) {
        const w = want.find((x) => x.name === c.security);
        expect({ value: at10(c.value), twr: at10(c.return), change: at10(c.contribution) }).toEqual(
          { value: w?.value, twr: w?.twr, change: w?.contribution },
        );
      }
      expect(cells.map((c) => at10(c.weight))).toEqual(["0.5190839695", "0.4809160305"]);
      expect(cells.reduce((a, c) => a.plus(dec(c.weight)), dec("0")).toFixed(10)).toBe(
        "1.0000000000",
      );
    });
  }

  it("the same security in two portfolios is one cell; a closed one has none", () => {
    const twice = positionsMap(
      [...positions, { security: "A", days: positions[0]?.days ?? [] }],
      null,
      TODAY,
    );
    expect(twice.find((c) => c.security === "A")?.value).toBe("1890");
    const early = positionsMap(positions, null, "2025-12-30");
    expect(early.map((c) => c.security)).toEqual(["A"]);
    expect(positionsMap([], null, TODAY)).toEqual([]);
  });
});
