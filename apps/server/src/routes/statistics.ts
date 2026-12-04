import {
  type BenchmarkLine,
  benchmarkYears,
  type CorrelationInput,
  type Correlations,
  correlations,
  dateOf,
  dayNumber,
  dec,
  type HorizonKind,
  horizonStart,
  periodReturns,
  round,
  type Statistics,
  statistics,
  toDecimalString,
  unitPricerIn,
} from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { benchmarkInput, benchmarkOf, benchmarkOver } from "../benchmark.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { OwnerSeries, SeriesCache } from "../performance.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const Return = Decimal.describe("Fraction: 0.05 is 5%");
const Money = Decimal.describe("EUR");

const StatisticsBody = z
  .object({
    start: CalendarDate.describe("The day whose closing value is the starting point"),
    end: CalendarDate,
    years: z
      .array(
        z.object({
          year: z.number().int(),
          months: z
            .array(Return.nullable())
            .length(12)
            .describe("January first; null outside the series"),
          total: Return,
          benchmark: Return.nullable(),
        }),
      )
      .describe("Whole series, whatever the horizon; oldest first"),
    benchmarkName: z.string().nullable(),
    drawdown: z.object({
      max: z
        .object({
          depth: Return,
          peak: CalendarDate,
          trough: CalendarDate,
          recovery: CalendarDate.nullable(),
        })
        .nullable(),
      current: Return,
      points: z.array(z.object({ date: CalendarDate, drawdown: Return })),
    }),
    marketDays: z.number().int(),
    volatility: Return.nullable().describe("Annualised; null below 20 market days"),
    bestDay: z.object({ date: CalendarDate, return: Return }).nullable(),
    worstDay: z.object({ date: CalendarDate, return: Return }).nullable(),
    bestMonth: z.object({ month: z.string(), return: Return }).nullable(),
    worstMonth: z.object({ month: z.string(), return: Return }).nullable(),
    positiveMonths: z.object({ positive: z.number().int(), total: z.number().int() }),
    distribution: z
      .array(z.number().int())
      .length(14)
      .describe("Market days: below −3%, twelve bins of 0.5%, 3% and above"),
    risk: z.object({
      riskFreeMean: Return.nullable().describe(
        "Mean of the €STR over the horizon, per year; null when no rate is known",
      ),
      sharpe: Decimal.nullable().describe("Null below 20 market days or without a rate"),
      sortino: Decimal.nullable(),
      benchmarkDays: z
        .number()
        .int()
        .describe("Market days on which the benchmark has a return: beta needs 20"),
      beta: Decimal.nullable().describe("Against the benchmark; null without one"),
      correlation: Decimal.nullable().describe("With the benchmark, −1 to 1"),
    }),
    rolling: z
      .array(
        z.object({
          date: CalendarDate,
          return: Return.describe("Of the twelve months ending on the day"),
          benchmark: Return.nullable(),
        }),
      )
      .describe("One per day of the horizon with a year of history behind it"),
    correlation: z
      .object({
        from: CalendarDate.describe(
          "Start of the sample: the horizon's, or the latest first price of the securities",
        ),
        days: z.number().int().describe("Weekdays in the sample"),
        average: Decimal.nullable().describe("Mean correlation of the pairs"),
        covered: Return.describe("Share of the value held that these securities make up"),
        leftOut: z.number().int().describe("Held securities left out: priced by hand, or small"),
        items: z
          .array(
            z.object({
              assetId: z.number().int(),
              name: z.string(),
              ticker: z.string().nullable(),
              weight: Return,
              volatility: Return.describe("Annualised, of its price in EUR"),
              riskShare: Return.nullable().describe("Share of the risk at today's weights"),
            }),
          )
          .describe("Largest value first, 15 at most"),
        matrix: z
          .array(z.array(Decimal.nullable()))
          .describe("Correlation of items[i] with items[j]; null on the diagonal and without one"),
      })
      .nullable()
      .describe("Null with fewer than two provider-priced securities or under 20 weekdays"),
    gain: z.object({
      prices: Money,
      fees: Money,
      incomeGross: Money,
      taxes: Money,
      net: Money,
      realised: Money,
      latent: Money,
    }),
    fees: Money,
    feeShare: Return.nullable().describe("Fees over the deposits of the horizon"),
    securities: z.array(
      z.object({
        assetId: z.number().int(),
        name: z.string(),
        ticker: z.string().nullable(),
        contribution: Money,
        twr: Return,
        xirr: Return.nullable().describe("Null when held for less than 365 days in the horizon"),
        daysHeld: z.number().int(),
        value: Money,
      }),
    ),
    concentration: z
      .object({
        count: z.number().int(),
        top1: Return,
        top5: Return,
        top10: Return,
        effective: Decimal.describe("1 / Σ w²"),
      })
      .nullable(),
    deposits: z.object({
      points: z.array(z.object({ date: CalendarDate, value: Money, netDeposits: Money })),
      unit: z.enum(["month", "year"]),
      bars: z.array(
        z.object({
          from: CalendarDate,
          to: CalendarDate,
          deposits: Money,
          withdrawals: Money,
          income: Money,
          net: Money,
        }),
      ),
    }),
    counts: z.object({
      buys: z.number().int(),
      sells: z.number().int(),
      income: z.number().int(),
      held: z.number().int(),
      firstMovement: CalendarDate,
    }),
  })
  .meta({ id: "Statistics" });

const Query = z.object({
  portfolioId: Id.optional(),
  horizon: z.enum(["1m", "ytd", "1y", "max", "custom"]),
  from: CalendarDate.optional().describe("custom: the starting point is the close of this day"),
  to: CalendarDate.optional().describe("custom"),
});

const r6 = (v: string) => round(v, 6);
const r2 = (v: string) => round(v, 2);

/** Months × years of the whole series, with the benchmark's year by year. */
function yearTable(series: OwnerSeries, benchmark: (string | null)[] | null) {
  const { months, years } = periodReturns(series.days);
  const byYear = new Map<number, (string | null)[]>();
  for (const m of months) {
    const year = Number(m.period.slice(0, 4));
    const row = byYear.get(year) ?? Array.from({ length: 12 }, () => null);
    row[Number(m.period.slice(5, 7)) - 1] = r6(m.return);
    byYear.set(year, row);
  }
  const bench = new Map(
    benchmark
      ? benchmarkYears(
          series.days.map((d) => d.date),
          benchmark,
        ).map((b) => [b.year, b.return])
      : [],
  );
  return years.map((y) => ({
    year: y.period,
    months: byYear.get(y.period) ?? [],
    total: r6(y.return),
    benchmark: ((v) => (v == null ? null : r6(v)))(bench.get(y.period)),
  }));
}

/** The securities held at the end of the horizon, as the correlation wants them. */
function heldSecurities(st: Statistics, series: OwnerSeries): CorrelationInput[] {
  const out: CorrelationInput[] = [];
  for (const s of st.securities) {
    if (!dec(s.value).greaterThan(0)) continue;
    const i = series.groups.findIndex((g) => String(g.asset.id) === s.security);
    const position = series.positions[i];
    if (!position) continue;
    // Known provider prices alone: a price entered by hand, or a trade's, says nothing day by day.
    const first = position.restatable ? position.prices[0]?.date : undefined;
    const priceOf = unitPricerIn({ ...position, tradePrices: [] }, series.today);
    out.push({
      security: s.security,
      value: s.value,
      firstPrice: first ?? null,
      priceOn: (date) => priceOf(date)?.price ?? null,
    });
  }
  return out;
}

function presentCorrelation(c: Correlations | null, series: OwnerSeries) {
  if (!c) return null;
  const assets = new Map(series.groups.map((g) => [String(g.asset.id), g.asset]));
  const index = new Map(c.items.map((item, i) => [item.security, i]));
  const matrix: (string | null)[][] = c.items.map(() => c.items.map(() => null));
  for (const p of c.pairs) {
    const i = index.get(p.a);
    const j = index.get(p.b);
    if (i === undefined || j === undefined) continue;
    const value = p.correlation && round(p.correlation, 4);
    (matrix[i] as (string | null)[])[j] = value;
    (matrix[j] as (string | null)[])[i] = value;
  }
  return {
    from: c.from,
    days: c.days,
    average: c.averageCorrelation && round(c.averageCorrelation, 4),
    covered: r6(c.covered),
    leftOut: c.leftOut,
    items: c.items.map((item) => ({
      assetId: Number(item.security),
      name: assets.get(item.security)?.name ?? "",
      ticker: assets.get(item.security)?.ticker ?? null,
      weight: r6(item.weight),
      volatility: r6(item.volatility),
      riskShare: item.riskShare && r6(item.riskShare),
    })),
    matrix,
  };
}

function present(st: Statistics, series: OwnerSeries) {
  const names = new Map(series.groups.map((g) => [String(g.asset.id), g.asset]));
  const fees = st.gain.fees.startsWith("-") ? st.gain.fees.slice(1) : st.gain.fees;
  return {
    start: st.start,
    end: st.end,
    drawdown: {
      max: st.drawdown.max && { ...st.drawdown.max, depth: r6(st.drawdown.max.depth) },
      current: r6(st.drawdown.current),
      points: st.drawdown.points.map((p) => ({ date: p.date, drawdown: r6(p.drawdown) })),
    },
    marketDays: st.marketDays,
    volatility: st.volatility && r6(st.volatility),
    bestDay: st.bestDay && { date: st.bestDay.date, return: r6(st.bestDay.return) },
    worstDay: st.worstDay && { date: st.worstDay.date, return: r6(st.worstDay.return) },
    bestMonth: st.bestMonth && { month: st.bestMonth.period, return: r6(st.bestMonth.return) },
    worstMonth: st.worstMonth && { month: st.worstMonth.period, return: r6(st.worstMonth.return) },
    positiveMonths: st.positiveMonths,
    distribution: [...st.distribution],
    risk: {
      riskFreeMean: st.risk.riskFreeMean && r6(toDecimalString(dec(st.risk.riskFreeMean).div(100))),
      sharpe: st.risk.sharpe && round(st.risk.sharpe, 4),
      sortino: st.risk.sortino && round(st.risk.sortino, 4),
      benchmarkDays: st.risk.benchmarkDays,
      beta: st.risk.beta && round(st.risk.beta, 4),
      correlation: st.risk.correlation && round(st.risk.correlation, 4),
    },
    rolling: st.rolling.map((p) => ({
      date: p.date,
      return: r6(p.return),
      benchmark: p.benchmark && r6(p.benchmark),
    })),
    correlation: presentCorrelation(
      correlations(heldSecurities(st, series), st.start, st.end),
      series,
    ),
    gain: {
      prices: r2(st.gain.prices),
      fees: r2(st.gain.fees),
      incomeGross: r2(st.gain.incomeGross),
      taxes: r2(st.gain.taxes),
      net: r2(st.gain.net),
      realised: r2(st.gain.realised),
      latent: r2(st.gain.latent),
    },
    fees: r2(fees),
    feeShare: st.feeShare && r6(st.feeShare),
    securities: st.securities.map((s) => {
      const asset = names.get(s.security);
      return {
        assetId: Number(s.security),
        name: asset?.name ?? "",
        ticker: asset?.ticker ?? null,
        contribution: r2(s.contribution),
        twr: r6(s.twr),
        xirr: s.xirr && r6(s.xirr),
        daysHeld: s.daysHeld,
        value: r2(s.value),
      };
    }),
    concentration: st.concentration && {
      count: st.concentration.count,
      top1: r6(st.concentration.top1),
      top5: r6(st.concentration.top5),
      top10: r6(st.concentration.top10),
      effective: round(st.concentration.effective, 2),
    },
    deposits: {
      points: st.deposits.points.map((p) => ({
        date: p.date,
        value: r2(p.value),
        netDeposits: r2(p.netDeposits),
      })),
      unit: st.deposits.unit,
      bars: st.deposits.bars.map((b) => ({
        from: b.from,
        to: b.to,
        deposits: r2(b.deposits),
        withdrawals: r2(b.withdrawals),
        income: r2(b.income),
        net: r2(b.net),
      })),
    },
    counts: st.counts,
  };
}

/** Distinct horizons kept per series: the four buttons and a custom range. */
const KEPT_HORIZONS = 5;

interface Kept {
  readonly horizons: Map<string, ReturnType<typeof present> | null>;
  readonly years: Map<string, ReturnType<typeof yearTable>>;
  /** The benchmark's line over the whole series, by benchmark. */
  readonly lines: Map<string, BenchmarkLine | null>;
}

export function statisticsRoutes(deps: { db: Db; series: SeriesCache }): FastifyPluginAsyncZod {
  /** About a second on 10 years and 50 securities: kept while the series (and the data) is the same. */
  const kept = new WeakMap<OwnerSeries, Kept>();
  const keptOf = (series: OwnerSeries) => {
    const known = kept.get(series) ?? { horizons: new Map(), years: new Map(), lines: new Map() };
    kept.set(series, known);
    return known;
  };

  /** The benchmark over the whole series: from the day before the first movement, one per day. */
  const lineOf = async (
    series: OwnerSeries,
    chosen: { assetId: number } | null,
  ): Promise<BenchmarkLine | null> => {
    const { lines } = keptOf(series);
    const key = String(chosen?.assetId ?? "none");
    if (lines.has(key)) return lines.get(key) ?? null;
    const first = series.days[0]?.date;
    let line: BenchmarkLine | null = null;
    if (chosen && first) {
      const start = dateOf(dayNumber(first) - 1);
      const over = benchmarkOver(
        await benchmarkInput(deps.db, chosen.assetId),
        { start, points: series.days },
        false,
      );
      line = over && { before: over.since === start ? "0" : null, values: over.values };
    }
    lines.set(key, line);
    return line;
  };

  const statisticsOf = async (
    series: OwnerSeries,
    start: string | null,
    end: string,
    benchmark: BenchmarkLine | null,
  ) => {
    const { horizons } = keptOf(series);
    // Keyed on the horizon as the engine clamps it, so out-of-range dates are one entry.
    const first = series.days[0]?.date;
    const before = first === undefined ? null : dateOf(dayNumber(first) - 1);
    const s = start === null || before === null || start < before ? "first" : start;
    const key = `${s}/${end > series.today ? series.today : end}`;
    if (horizons.has(key)) return horizons.get(key) ?? null;
    const days = series.positionDays();
    const riskFree = await deps.db
      .selectFrom("risk_free_rates")
      .select(["date", "rate"])
      .orderBy("date")
      .execute();
    const st = statistics({
      days: series.days,
      positions: series.groups.map((g, i) => ({
        security: String(g.asset.id),
        type: g.asset.type,
        movements: series.positions[i]?.movements ?? [],
        days: days[i] ?? [],
      })),
      taxes: series.taxes,
      start,
      end,
      riskFree,
      benchmark,
    });
    const body = st && present(st, series);
    horizons.set(key, body);
    const oldest = horizons.keys().next().value;
    if (horizons.size > KEPT_HORIZONS && oldest !== undefined) horizons.delete(oldest);
    return body;
  };

  const yearsOf = async (series: OwnerSeries, chosen: { assetId: number } | null) => {
    const { years } = keptOf(series);
    const key = String(chosen?.assetId ?? "none");
    const known = years.get(key);
    if (known) return known;
    const line = await lineOf(series, chosen);
    const table = yearTable(series, line ? [...line.values] : null);
    years.set(key, table);
    return table;
  };

  return async (app) => {
    app.get(
      "/statistics",
      {
        schema: {
          operationId: "getStatistics",
          summary: "Statistics of one portfolio or of all (Total) over a horizon",
          tags: ["analysis"],
          querystring: Query,
          response: {
            200: z.object({
              statistics: StatisticsBody.nullable().describe(
                "Null when there is nothing in the horizon",
              ),
            }),
            400: ApiError,
            401: ApiError,
            404: ApiError,
          },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const id = q.portfolioId ?? null;
        if (q.horizon === "custom" && (!q.from || !q.to || q.from >= q.to)) {
          return reply.code(400).send({ error: "invalid_range" });
        }
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const series = await deps.series(request.auth.id, id);
        const [start, end] =
          q.horizon === "custom"
            ? [q.from ?? null, q.to ?? series.today]
            : [horizonStart(q.horizon as HorizonKind, series.today, series.session), series.today];
        const chosen = await benchmarkOf(deps.db, request.auth.id, id);
        const st = await statisticsOf(series, start, end, await lineOf(series, chosen));
        if (!st) return { statistics: null };
        const years = await yearsOf(series, chosen);
        return {
          statistics: {
            ...st,
            years,
            benchmarkName:
              chosen && years.some((y: { benchmark: string | null }) => y.benchmark !== null)
                ? chosen.name
                : null,
          },
        };
      },
    );
  };
}
