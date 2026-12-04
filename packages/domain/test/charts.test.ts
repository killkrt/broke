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
