import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type DecimalString, round, toDecimalString } from "../src/decimal.ts";
import {
  barUnitFor,
  dailyChanges,
  dailyReturns,
  horizonStart,
  performance,
  xirr,
} from "../src/returns.ts";
import { valuationSeries } from "../src/series.ts";
import { exampleE, exampleE4, exampleI, exampleJ } from "./series-examples.ts";

/** Golden examples E, F, I, J, K, computed independently from domain.md. */
const golden = JSON.parse(
  readFileSync(new URL("./fixtures/returns.json", import.meta.url), "utf8"),
);
const at10 = (v: DecimalString | null | undefined) => (v == null ? v : round(v, 10));
const examples = { E: exampleE, I: exampleI, J: exampleJ };
const series = {
  E: valuationSeries(exampleE, "2025-01-09"),
  I: valuationSeries(exampleI, "2025-06-14"),
  J: valuationSeries(exampleJ, "2025-06-11"),
};

describe("returns: golden examples", () => {
  for (const id of ["E", "I", "J"] as const) {
    it(`${id}: daily changes and returns`, () => {
      const days = series[id];
      const changes = dailyChanges(days);
      const returns = dailyReturns(days);
      expect(
        days.map((d, i) => ({
          date: d.date,
          change: at10(toDecimalString(changes[i] as NonNullable<(typeof changes)[0]>)),
          dailyReturn: at10(toDecimalString(returns[i] as NonNullable<(typeof returns)[0]>)),
        })),
      ).toEqual(
        golden.series[id].map(({ date, change, dailyReturn }: Record<string, string>) => ({
          date,
          change,
          dailyReturn,
        })),
      );
    });
  }

  it("E over the whole series", () => {
    const p = performance(series.E, null, "2025-01-09", exampleE);
    expect({ twr: at10(p?.twr), change: at10(p?.change) }).toEqual(golden.horizons.E);
    expect(p?.twr).toBe("0.05");
    expect(p?.xirr).toBeNull();
  });

  for (const id of ["I", "J"] as const) {
    for (const h of golden.horizons[id]) {
      it(`${id} over (${h.s}, ${h.e}]`, () => {
        const p = performance(series[id], h.s, h.e, examples[id]);
        expect({ s: p?.start, e: p?.end, twr: at10(p?.twr), change: at10(p?.change) }).toEqual(h);
      });
    }
  }

  it("XIRR: F and K", () => {
    const flows = (...list: [string, string][]) => list.map(([date, amount]) => ({ date, amount }));
    expect(
      at10(xirr(flows(["2024-01-01", "-1000"], ["2024-07-01", "-1000"], ["2025-01-01", "2200"]))),
    ).toBe(golden.xirr.F);
    expect(
      at10(
        xirr(
          flows(
            ["2024-03-15", "-5000"],
            ["2024-09-02", "-1000"],
            ["2025-01-20", "300"],
            ["2025-06-30", "700"],
            ["2025-11-28", "5600"],
          ),
        ),
      ),
    ).toBe(golden.xirr.K1);
    expect(at10(xirr(flows(["2024-01-01", "-1000"], ["2025-06-01", "600"])))).toBe(golden.xirr.K2);
  });
});

describe("total gain, simple return and drawdown (Example E, continued)", () => {
  const days = valuationSeries(exampleE4, "2025-01-10");
  const at6 = (v: DecimalString | null) => (v === null ? null : round(v, 6));
  const view = (p: ReturnType<typeof performance>) =>
    p?.points.map((x) => ({
      date: x.date,
      deposited: at6(x.deposited),
      gain: at6(x.gain),
      gainBase: at6(x.gainBase),
      simple: at6(x.simple),
      drawdown: at6(x.drawdown),
      cost: at6(x.cost),
      onCost: at6(x.onCost),
      onCostPercent: at6(x.onCostPercent),
    }));

  it("over the whole series", () => {
    expect(view(performance(days, null, "2025-01-10", exampleE4))).toEqual([
      {
        date: "2025-01-06",
        deposited: "1000",
        gain: "0",
        gainBase: "1000",
        simple: "0",
        drawdown: "0",
        cost: "1000",
        onCost: "0",
        onCostPercent: "0",
      },
      {
        date: "2025-01-07",
        deposited: "1000",
        gain: "100",
        gainBase: "1000",
        simple: "0.1",
        drawdown: "0",
        cost: "1000",
        onCost: "100",
        onCostPercent: "0.1",
      },
      {
        date: "2025-01-08",
        deposited: "2100",
        gain: "-120",
        gainBase: "2100",
        simple: "-0.057143",
        drawdown: "-0.1",
        cost: "2100",
        onCost: "-120",
        onCostPercent: "-0.057143",
      },
      {
        date: "2025-01-09",
        deposited: "1575",
        gain: "0",
        gainBase: "1575",
        simple: "0",
        drawdown: "-0.045455",
        cost: "1575",
        onCost: "0",
        onCostPercent: "0",
      },
      {
        date: "2025-01-10",
        deposited: "1575",
        gain: "30",
        gainBase: "1575",
        simple: "0.019048",
        drawdown: "-0.027273",
        cost: "1575",
        onCost: "0",
        onCostPercent: "0",
      },
    ]);
  });

  // Expected values computed independently from the formulas of domain.md "Gain over a horizon".
  it("over (1, 4]: the gain of the horizon, as if bought at the close of day 1", () => {
    const p = view(performance(days, "2025-01-07", "2025-01-10", exampleE4));
    expect(p?.map((x) => x.drawdown)).toEqual(["0", "-0.1", "-0.045455", "-0.027273"]);
    expect(p?.map((x) => x.deposited)).toEqual(["1000", "2100", "1575", "1575"]);
    expect(p?.map((x) => x.gain)).toEqual(["0", "-220", "-100", "-70"]);
    expect(p?.map((x) => x.gainBase)).toEqual(["1100", "2200", "1675", "1675"]);
    expect(p?.map((x) => x.simple)).toEqual(["0", "-0.1", "-0.059701", "-0.041791"]);
    expect(p?.map((x) => x.cost)).toEqual(["1100", "2200", "1650", "1650"]);
    expect(p?.map((x) => x.onCost)).toEqual(["0", "-220", "-75", "-75"]);
    expect(p?.map((x) => x.onCostPercent)).toEqual(["0", "-0.1", "-0.045455", "-0.045455"]);
  });

  // domain.md "Under the headline value": the amount is the change, the percent its simple return.
  it("gives the simple return of the horizon with its change, whatever the points", () => {
    const whole = performance(days, null, "2025-01-10", null);
    expect({ change: whole?.change, simple: at6(whole?.simple ?? null) }).toEqual({
      change: "30",
      simple: "0.019048",
    });
    const part = performance(days, "2025-01-07", "2025-01-10", null);
    expect({
      change: part?.change,
      simple: at6(part?.simple ?? null),
      twr: at6(part?.twr ?? null),
    }).toEqual({ change: "-70", simple: "-0.041791", twr: "-0.027273" });
    const drawn = performance(days, "2025-01-07", "2025-01-10", exampleE4);
    expect(drawn?.simple).toBe(drawn?.points.at(-1)?.simple);
    expect(drawn?.change).toBe(drawn?.points.at(-1)?.gain);
  });

  it("over (3, 4]: only the dividend, and nothing on cost", () => {
    const p = view(performance(days, "2025-01-09", "2025-01-10", exampleE4));
    expect(p?.map((x) => x.gain)).toEqual(["0", "30"]);
    expect(p?.map((x) => x.gainBase)).toEqual(["1575", "1575"]);
    expect(p?.map((x) => x.simple)).toEqual(["0", "0.019048"]);
    expect(p?.map((x) => x.cost)).toEqual(["1575", "1575"]);
    expect(p?.map((x) => x.onCost)).toEqual(["0", "0"]);
    expect(p?.map((x) => x.onCostPercent)).toEqual(["0", "0"]);
  });

  it("over (1, 4] with everything sold on day 4: no base and no cost left", () => {
    const sold = [
      {
        ...(exampleE4[0] as (typeof exampleE4)[number]),
        movements: [
          ...(exampleE4[0] as (typeof exampleE4)[number]).movements,
          {
            id: "sell-all",
            type: "sell" as const,
            date: "2025-01-10",
            quantity: "15",
            price: "200",
            fees: "0",
            fxRate: "1",
          },
        ],
      },
    ];
    const last = view(
      performance(valuationSeries(sold, "2025-01-10"), "2025-01-07", "2025-01-10", sold),
    )?.at(-1);
    expect(last).toMatchObject({
      gain: "1355",
      gainBase: "-1325",
      simple: null,
      cost: "0",
      onCost: "0",
      onCostPercent: null,
    });
  });

  it("has no simple return once more was taken out than put in", () => {
    const sold = [
      {
        ...(exampleE[0] as (typeof exampleE)[number]),
        movements: [
          ...(exampleE[0] as (typeof exampleE)[number]).movements,
          {
            id: "sell-all",
            type: "sell" as const,
            date: "2025-01-10",
            quantity: "15",
            price: "200",
            fees: "0",
            fxRate: "1",
          },
        ],
      },
    ];
    const p = performance(valuationSeries(sold, "2025-01-10"), null, "2025-01-10", sold);
    const last = p?.points.at(-1);
    // N = 1 575 − 3 000 = −1 425; G = 0 + 1 425 = +1 425.
    expect({ deposited: last?.deposited, gain: last?.gain, simple: last?.simple }).toEqual({
      deposited: "-1425",
      gain: "1425",
      simple: null,
    });
  });
});

describe("XIRR edges", () => {
  it("has none without a sign change, and 0 when nothing was gained", () => {
    expect(xirr([])).toBeNull();
    expect(xirr([{ date: "2024-01-01", amount: "-1000" }])).toBeNull();
    expect(
      xirr([
        { date: "2024-01-01", amount: "-1000" },
        { date: "2025-06-01", amount: "0" },
      ]),
    ).toBeNull();
    expect(
      xirr([
        { date: "2024-01-01", amount: "-1000" },
        { date: "2025-06-01", amount: "1000" },
      ]),
    ).toBe("0");
  });

  it("solves extreme gains and near-total losses", () => {
    const one = (amount: string) =>
      at10(
        xirr([
          { date: "2024-01-01", amount: "-1000" },
          { date: "2024-12-31", amount },
        ]),
      );
    expect(one("50000")).toBe("49");
    expect(one("1")).toBe("-0.999");
  });
});

describe("horizons and bars", () => {
  it("starts where domain.md says", () => {
    const at = (kind: Parameters<typeof horizonStart>[0], today: string, session = today) =>
      horizonStart(kind, today, session);
    expect(at("1w", "2026-11-30")).toBe("2026-11-23");
    expect(at("1m", "2026-03-31")).toBe("2026-02-28");
    expect(at("ytd", "2026-11-30")).toBe("2025-12-31");
    expect(at("1y", "2028-02-29")).toBe("2027-02-28");
    expect(at("max", "2026-11-30")).toBeNull();
    expect(at("1d", "2026-11-29", "2026-11-27")).toBe("2026-11-26");
  });

  it("I by week, cut to the horizon", () => {
    // The engine picks days for a horizon this short; weeks are checked on the same change sums.
    const p = performance(series.I, null, "2025-06-14", exampleI);
    expect(p?.barUnit).toBe("day");
    const sum = (from: string, to: string) =>
      p?.bars
        .filter((b) => b.from >= from && b.to <= to)
        .reduce((s, b) => s + Number(b.change), 0) ?? 0;
    for (const w of golden.bars.I.weeks) {
      expect(sum(w.from, w.to)).toBeCloseTo(Number(w.change), 9);
    }
  });

  it("groups by calendar week and month, the last bar cut at the end", () => {
    const weeks = performance(
      valuationSeries(exampleJ, "2025-07-10"),
      null,
      "2025-07-10",
      exampleJ,
    );
    expect(weeks?.barUnit).toBe("week");
    expect(weeks?.bars.map((b) => [b.from, b.to])).toEqual([
      ["2025-06-02", "2025-06-08"],
      ["2025-06-09", "2025-06-15"],
      ["2025-06-16", "2025-06-22"],
      ["2025-06-23", "2025-06-29"],
      ["2025-06-30", "2025-07-06"],
      ["2025-07-07", "2025-07-10"],
    ]);
    expect(weeks?.bars.map((b) => b.change)).toEqual(["24", "30", "0", "0", "0", "0"]);
    const months = performance(
      valuationSeries(exampleJ, "2025-11-10"),
      null,
      "2025-11-10",
      exampleJ,
    );
    expect(months?.barUnit).toBe("month");
    expect(months?.bars[0]).toEqual({ from: "2025-06-02", to: "2025-06-30", change: "54" });
    expect(months?.bars.at(-1)).toMatchObject({ from: "2025-11-01", to: "2025-11-10" });
    expect([barUnitFor(31), barUnitFor(32), barUnitFor(124), barUnitFor(125)]).toEqual([
      "day",
      "week",
      "week",
      "month",
    ]);
  });

  it("starts at zero with the closing value of the first day", () => {
    const p = performance(series.I, "2025-06-05", "2025-06-10", exampleI);
    expect(p?.points[0]).toMatchObject({ date: "2025-06-05", twr: "0" });
    expect(p?.points).toHaveLength(6);
    expect(performance(series.I, "2025-06-14", "2025-06-14", exampleI)).toBeNull();
    expect(performance([], null, "2025-06-14", [])).toBeNull();
  });

  it("XIRR is counted from the first money at work, not from an empty start", () => {
    const trade = (type: "buy" | "sell", date: string) =>
      ({ id: date, type, date, quantity: "1", price: "100", fees: "0", fxRate: "1" }) as const;
    const emptied = {
      type: "etf" as const,
      movements: [
        trade("buy", "2024-01-02"),
        trade("sell", "2024-03-01"),
        trade("buy", "2025-11-20"),
      ],
      prices: [
        { date: "2024-01-02", price: "100" },
        { date: "2025-11-30", price: "105" },
      ],
      restatable: true,
      tradePrices: [],
      rates: null,
      tradeRates: [],
    };
    const days = valuationSeries([emptied], "2025-11-30");
    const p = performance(days, "2024-11-30", "2025-11-30", [emptied]);
    expect(p).toMatchObject({ startValue: "0", base: "100", xirr: null });
  });

  it("XIRR appears from 365 days on", () => {
    const year = (to: string) =>
      performance(valuationSeries(exampleJ, to), null, to, exampleJ)?.xirr;
    expect(year("2026-06-01")).toBeNull();
    expect(year("2026-06-02")).not.toBeNull();
  });
});
