import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { benchmarkSeries } from "../src/analysis.ts";
import { type CorrelationInput, correlations } from "../src/correlation.ts";
import { dateOf, dayNumber } from "../src/days.ts";
import { type DecimalString, dec, round, toDecimalString } from "../src/decimal.ts";
import { dailyReturns, performance } from "../src/returns.ts";
import { type SeriesPosition, unitPricerIn, valuationSeries } from "../src/series.ts";
import { benchmarkYears, combineSeries, periodReturns, statistics } from "../src/statistics.ts";
import { exampleQ, exampleRolling, exampleV } from "./series-examples.ts";

/** Golden Example Q, computed independently from domain.md "Statistics". */
const golden = JSON.parse(
  readFileSync(new URL("./fixtures/statistics.json", import.meta.url), "utf8"),
);
const at10 = (v: DecimalString | null | undefined) => (v == null ? v : round(v, 10));
const TODAY = "2026-02-06";
const days = valuationSeries([exampleQ.A, exampleQ.B], TODAY);
const positions = (["A", "B"] as const).map((name) => ({
  security: name,
  type: exampleQ[name].type,
  movements: exampleQ[name].movements,
  days: valuationSeries([exampleQ[name]], TODAY),
}));
const HORIZONS = { max: null, custom: "2026-01-09" } as const;

describe("statistics: golden Example Q", () => {
  it("series", () => {
    const r = dailyReturns(days);
    expect(
      days.map((d, i) => ({
        date: d.date,
        value: at10(toDecimalString(d.value)),
        deposits: at10(toDecimalString(d.deposits)),
        withdrawals: at10(toDecimalString(d.withdrawals)),
        income: at10(toDecimalString(d.income)),
        dailyReturn: at10(toDecimalString(r[i] as NonNullable<(typeof r)[0]>)),
      })),
    ).toEqual(golden.series);
  });

  it("months and years", () => {
    const p = periodReturns(days);
    expect(p.months.map((m) => ({ month: m.period, return: at10(m.return) }))).toEqual(
      golden.months,
    );
    expect(p.years.map((y) => ({ year: y.period, return: at10(y.return) }))).toEqual(golden.years);
  });

  for (const [name, start] of Object.entries(HORIZONS)) {
    it(`horizon ${name}`, () => {
      const st = statistics({ days, positions, taxes: exampleQ.taxes, start, end: TODAY });
      if (!st) throw new Error("no statistics");
      const g = golden.horizons[name];
      const dated = (x: { date: string; return: string } | null) =>
        x && { date: x.date, return: at10(x.return) };
      const month = (x: { period: string; return: string } | null) =>
        x && { month: x.period, return: at10(x.return) };
      const first = st.deposits.points[0];
      const last = st.deposits.points.at(-1);
      const point = (x: typeof first) =>
        x && { date: x.date, value: at10(x.value), netDeposits: at10(x.netDeposits) };
      expect({
        s: st.start,
        e: st.end,
        drawdown: {
          max: st.drawdown.max && { ...st.drawdown.max, depth: at10(st.drawdown.max.depth) },
          current: at10(st.drawdown.current),
        },
        marketDays: st.marketDays,
        volatility: at10(st.volatility),
        bestDay: dated(st.bestDay),
        worstDay: dated(st.worstDay),
        bestMonth: month(st.bestMonth),
        worstMonth: month(st.worstMonth),
        positiveMonths: st.positiveMonths,
        distribution: st.distribution,
        gain: Object.fromEntries(Object.entries(st.gain).map(([k, v]) => [k, at10(v)])),
        feeShare: at10(st.feeShare),
        securities: st.securities.map((x) => ({
          name: x.security,
          contribution: at10(x.contribution),
          twr: at10(x.twr),
          xirr: x.xirr,
          daysHeld: x.daysHeld,
          value: at10(x.value),
        })),
        concentration: st.concentration && {
          count: st.concentration.count,
          top1: at10(st.concentration.top1),
          top5: at10(st.concentration.top5),
          top10: at10(st.concentration.top10),
          effective: at10(st.concentration.effective),
        },
        deposits: {
          first: point(first),
          last: point(last),
          points: st.deposits.points.length,
          bars: st.deposits.bars.map((b) => ({
            from: b.from,
            to: b.to,
            deposits: at10(b.deposits),
            withdrawals: at10(b.withdrawals),
            income: at10(b.income),
            net: at10(b.net),
          })),
        },
        counts: st.counts,
      }).toEqual(g);
    });
  }
});

describe("statistics: rules", () => {
  it("net gain plus taxes is the change of the horizon", () => {
    const st = statistics({ days, positions, taxes: exampleQ.taxes, start: null, end: TODAY });
    const p = performance(days, null, TODAY, [exampleQ.A, exampleQ.B]);
    expect(toDecimalString(dec(st?.gain.net ?? "0").plus(8))).toBe(p?.change);
  });

  it("combines the positions of one security in several portfolios", () => {
    const a = valuationSeries([exampleQ.A], TODAY);
    const both = combineSeries([a, a]);
    expect(both).toHaveLength(a.length);
    const end = (list: typeof a) => toDecimalString(list.at(-1)?.value ?? dec("0"));
    expect(end(both)).toBe(toDecimalString(dec(end(a)).times(2)));
  });

  it("benchmark per year from its cumulative line", () => {
    expect(
      benchmarkYears(
        ["2025-12-30", "2025-12-31", "2026-01-02", "2026-02-06"],
        [null, "0.02", "0.01", "0.05"],
      ),
    ).toEqual([
      { year: 2025, return: "0.02" },
      { year: 2026, return: toDecimalString(dec("1.05").div(dec("1.02")).minus(1)) },
    ]);
    expect(benchmarkYears(["2025-12-31", "2026-01-05"], [null, "0.03"])).toEqual([
      { year: 2025, return: null },
      { year: 2026, return: "0.03" },
    ]);
  });

  it("the drawdown chart starts from 0 on s, also before the first movement", () => {
    const st = statistics({ days, positions, taxes: [], start: null, end: TODAY });
    expect(st?.drawdown.points[0]).toEqual({ date: "2025-12-21", drawdown: "0" });
    expect(st?.drawdown.points).toHaveLength(days.length + 1);
  });

  it("no statistics before the first movement", () => {
    expect(
      statistics({ days, positions, taxes: [], start: "2025-01-01", end: "2025-06-01" }),
    ).toBeNull();
  });
});

describe("statistics: golden Example V (risk, rolling return)", () => {
  const risk = JSON.parse(readFileSync(new URL("./fixtures/risk.json", import.meta.url), "utf8"));
  /** The benchmark's line over the whole series, as the server builds it. */
  const lineOver = (series: typeof days, closes: typeof exampleV.benchmark) => {
    const start = dateOf(dayNumber(series[0]?.date ?? "") - 1);
    const line = benchmarkSeries(
      { prices: closes, rates: null },
      start,
      series.map((d) => d.date),
    );
    return line && { before: line.since === start ? "0" : null, values: line.values };
  };
  const benchmark = lineOver(days, exampleV.benchmark);

  for (const [name, start] of Object.entries(HORIZONS)) {
    it(`horizon ${name}: Sharpe, Sortino, beta and correlation with the benchmark`, () => {
      const st = statistics({
        days,
        positions,
        taxes: exampleQ.taxes,
        start,
        end: TODAY,
        riskFree: exampleV.riskFree,
        benchmark,
      });
      const g = risk.horizons[name];
      expect(st?.marketDays).toBe(g.marketDays);
      expect({
        riskFreeMean: at10(st?.risk.riskFreeMean),
        sharpe: at10(st?.risk.sharpe),
        sortino: at10(st?.risk.sortino),
        benchmarkDays: st?.risk.benchmarkDays,
        beta: at10(st?.risk.beta),
        correlation: at10(st?.risk.correlation),
        rolling: st?.rolling,
      }).toEqual({
        riskFreeMean: g.riskFreeMean,
        sharpe: g.sharpe,
        sortino: g.sortino,
        benchmarkDays: g.benchmarkDays,
        beta: g.beta,
        correlation: g.correlation,
        rolling: g.rolling,
      });
    });
  }

  it("without rates or benchmark the figures have no value; the rest is unchanged", () => {
    const bare = statistics({ days, positions, taxes: exampleQ.taxes, start: null, end: TODAY });
    expect(bare?.risk).toEqual({
      riskFreeMean: null,
      sharpe: null,
      sortino: null,
      benchmarkDays: 0,
      beta: null,
      correlation: null,
    });
    // Under 20 market days: the mean rate alone.
    const short = statistics({
      days,
      positions,
      taxes: exampleQ.taxes,
      start: "2026-01-23",
      end: TODAY,
      riskFree: exampleV.riskFree,
      benchmark,
    });
    expect(short?.risk).toMatchObject({
      riskFreeMean: "1.9",
      sharpe: null,
      sortino: null,
      beta: null,
    });
    expect(short?.risk.benchmarkDays).toBe(10);
  });

  it("rolling twelve-month return: from the first day with a year behind it", () => {
    const today = "2026-03-10";
    const series = valuationSeries([exampleRolling], today);
    const st = statistics({
      days: series,
      positions: [
        { security: "E", type: "etf", movements: exampleRolling.movements, days: series },
      ],
      taxes: [],
      start: null,
      end: today,
    });
    expect(
      st?.rolling.map((p) => ({ date: p.date, return: at10(p.return), benchmark: p.benchmark })),
    ).toEqual(risk.rolling);
    // A shorter horizon shows its own days; with a benchmark, its twelve months beside.
    const withBench = statistics({
      days: series,
      positions: [],
      taxes: [],
      start: "2026-03-08",
      end: today,
      benchmark: lineOver(series, [
        { date: "2025-01-30", price: "50" },
        { date: "2026-03-10", price: "55" },
      ]),
    });
    expect(withBench?.rolling.map((p) => ({ ...p, return: at10(p.return) }))).toEqual([
      {
        date: "2026-03-09",
        return: "0.1523809524",
        benchmark: "0",
      },
      { date: "2026-03-10", return: "0.2", benchmark: "0.1" },
    ]);
  });
});

describe("correlation between securities: golden Example V", () => {
  const risk = JSON.parse(readFileSync(new URL("./fixtures/risk.json", import.meta.url), "utf8"));
  /** A security as the server hands it over: known prices only, in units of today. */
  const held = (security: string, p: SeriesPosition, value: string): CorrelationInput => {
    const priceOf = unitPricerIn({ ...p, tradePrices: [] }, TODAY);
    return {
      security,
      value,
      firstPrice: p.prices[0]?.date ?? null,
      priceOn: (date) => priceOf(date)?.price ?? null,
    };
  };
  const A = held("A", exampleQ.A, "945");
  const B = held("B", exampleQ.B, "1020");

  for (const [name, start] of [
    ["max", "2025-12-21"],
    ["custom", "2026-01-09"],
  ] as const) {
    it(`horizon ${name}: sample, volatilities, correlation, weights and shares of the risk`, () => {
      const c = correlations([A, B], start, TODAY);
      const g = risk.horizons[name].securities;
      expect({
        from: c?.from,
        days: c?.days,
        items: c?.items.map((i) => ({
          security: i.security,
          weight: at10(i.weight),
          volatility: at10(i.volatility),
          riskShare: at10(i.riskShare),
        })),
        pairs: c?.pairs.map((p) => ({ ...p, correlation: at10(p.correlation) })),
        averageCorrelation: at10(c?.averageCorrelation),
      }).toEqual(g);
      expect(c).toMatchObject({ covered: "1", leftOut: 0 });
    });
  }

  it("leaves out what is priced by hand; needs two securities and 20 weekdays", () => {
    const manual = { ...A, security: "M", value: "35", firstPrice: null };
    const c = correlations([A, manual, B], "2025-12-21", TODAY);
    expect(c?.items.map((i) => i.security)).toEqual(["B", "A"]);
    expect(c).toMatchObject({ covered: "0.9825", leftOut: 1 });
    expect(correlations([A, manual], "2025-12-21", TODAY)).toBeNull();
    expect(correlations([A, B], "2026-01-12", TODAY)).toBeNull();
    expect(correlations([], "2025-12-21", TODAY)).toBeNull();
  });

  it("a security that never moved has no correlation and carries no risk", () => {
    const flat = { ...A, security: "F", value: "500", priceOn: () => dec("10") };
    const c = correlations([A, flat], "2026-01-09", TODAY);
    expect(c?.pairs).toEqual([{ a: "A", b: "F", correlation: null }]);
    expect(c?.averageCorrelation).toBeNull();
    expect(c?.items.map((i) => [i.security, at10(i.riskShare)])).toEqual([
      ["A", "1"],
      ["F", "0"],
    ]);
  });

  it("keeps the fifteen largest", () => {
    const many = Array.from({ length: 18 }, (_, i) => ({
      ...(i % 2 === 0 ? A : B),
      security: `S${i}`,
      value: String(100 + i),
    }));
    const c = correlations(many, "2026-01-09", TODAY);
    expect(c?.items).toHaveLength(15);
    expect(c?.items[0]?.security).toBe("S17");
    expect(c?.leftOut).toBe(3);
    expect(c?.pairs).toHaveLength(105);
    const shares = c?.items.reduce((a, i) => a.plus(dec(i.riskShare ?? "0")), dec("0"));
    expect(shares?.toFixed(10)).toBe("1.0000000000");
  });
});
