import { round } from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { benchmarkInput, benchmarkOf, benchmarkOver, benchmarkSession } from "../benchmark.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import {
  type Horizon,
  openAssetIds,
  performanceOf,
  type SeriesCache,
  seriesCache,
  sessionChart,
} from "../performance.ts";
import type { Prices } from "../prices/index.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const Performance = z
  .object({
    start: CalendarDate.describe("The day whose closing value is the starting point"),
    end: CalendarDate,
    startValue: Decimal,
    base: Decimal.describe("Starting value plus the deposits of the horizon"),
    endValue: Decimal,
    change: Decimal.describe("Change net of deposits over the horizon, EUR"),
    twr: Decimal.describe("Time-weighted return over the horizon; 0.05 is 5%"),
    simple: Decimal.nullable().describe(
      "Simple return of the horizon: change over the starting value plus the net deposits of the horizon; null when that is 0 or less",
    ),
    xirr: Decimal.nullable().describe(
      "Personal annual return; null below 365 days or when it does not exist",
    ),
    points: z
      .array(
        z.object({
          date: CalendarDate,
          value: Decimal,
          twr: Decimal.describe("Cumulative from the start of the horizon"),
          staleSince: CalendarDate.nullable().describe(
            "Date of the oldest price in use, when prices older than five trading days make up most of the value",
          ),
          deposited: Decimal.describe("Net deposits since the first movement, EUR"),
          gain: Decimal.describe(
            "Total gain of the horizon: the change of value − net deposits + income since its start, EUR; since the first movement when the horizon starts before it",
          ),
          gainBase: Decimal.describe(
            "What `simple` is made on: the value at the start of the horizon plus the net deposits since, EUR",
          ),
          simple: Decimal.nullable().describe("gain over gainBase; null when it is 0 or less"),
          drawdown: Decimal.describe("Below the highest TWR of the horizon so far; −0.05 is −5%"),
          cost: Decimal.describe(
            "Cost of what is held, EUR, what was held at the start of the horizon counted at its value then; the invested capital when the horizon starts before the first movement",
          ),
          onCost: Decimal.describe("Gain/loss on cost of the horizon: value − cost, EUR"),
          onCostPercent: Decimal.nullable().describe("onCost over cost; null when cost is 0"),
        }),
      )
      .describe("One per calendar day, rounded for display"),
    barUnit: z.enum(["day", "week", "month"]),
    bars: z
      .array(z.object({ from: CalendarDate, to: CalendarDate, change: Decimal }))
      .describe("Change net of deposits per period, first and last cut to the horizon"),
  })
  .meta({ id: "Performance" });

const BenchmarkLine = z
  .object({
    assetId: z.number().int(),
    name: z.string(),
    since: CalendarDate.describe(
      "Where the line starts from 0: the start of the horizon, or the first price known after it",
    ),
    twr: Decimal.describe("Return at the end of the horizon"),
    points: z
      .array(Decimal.nullable())
      .describe("One per point of the performance; null before `since`"),
    session: z
      .array(Decimal)
      .nullable()
      .describe("1d: one per point of the session; null when it has no bars of that session"),
  })
  .meta({ id: "BenchmarkLine" });

const Session = z
  .object({
    date: CalendarDate,
    baseline: Decimal.describe("Value now minus the change of the day"),
    points: z.array(
      z.object({
        at: z.iso.datetime(),
        value: Decimal,
        twr: Decimal.describe("Return of the day so far; 0.05 is 5%"),
      }),
    ),
  })
  .meta({ id: "SessionChart" });

const Query = z.object({
  portfolioId: Id.optional(),
  horizon: z.enum(["1d", "1w", "1m", "ytd", "1y", "max", "custom"]),
  from: CalendarDate.optional().describe("custom: the starting point is the close of this day"),
  to: CalendarDate.optional().describe("custom"),
});

export function performanceRoutes(deps: {
  db: Db;
  prices: Prices;
  now?: () => Date;
  /** Shared with the statistics. */
  series?: SeriesCache;
}): FastifyPluginAsyncZod {
  const seriesFor = deps.series ?? seriesCache(deps.db, deps.now);
  return async (app) => {
    app.get(
      "/performance",
      {
        schema: {
          operationId: "getPerformance",
          summary: "Returns and charts of one portfolio or of all (Total) over a horizon",
          tags: ["overview"],
          querystring: Query,
          response: {
            200: z.object({
              performance: Performance.nullable(),
              session: Session.nullable().describe(
                "1d only: the last session by minute; null when no position has intraday data",
              ),
              benchmark: BenchmarkLine.nullable().describe(
                "The benchmark of the portfolio (or of the Total) over the same horizon; null without one or without its prices",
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
        let horizon: Horizon;
        if (q.horizon === "custom") {
          if (!q.from || !q.to || q.from >= q.to) {
            return reply.code(400).send({ error: "invalid_range" });
          }
          horizon = { kind: "custom", from: q.from, to: q.to };
        } else {
          horizon = { kind: q.horizon };
        }
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const chosen = await benchmarkOf(deps.db, request.auth.id, id);
        const benchmark = async (p: ReturnType<typeof performanceOf>) => {
          const input = chosen && p ? await benchmarkInput(deps.db, chosen.assetId) : null;
          const line = input && p ? benchmarkOver(input, p, horizon.kind === "1d") : null;
          if (!chosen || !input || !line) return null;
          const points = line.values.map((v) => (v === null ? null : round(v, 6)));
          return {
            input,
            line,
            view: {
              assetId: chosen.assetId,
              name: chosen.name,
              since: line.since,
              twr: points.at(-1) ?? "0",
              points,
              session: null as string[] | null,
            },
          };
        };
        let series = await seriesFor(request.auth.id, id);
        if (horizon.kind !== "1d") {
          const p = performanceOf(series, horizon);
          return { performance: p, session: null, benchmark: (await benchmark(p))?.view ?? null };
        }
        // Bars fetched for the first time may come with a newer quote: value and chart must agree.
        const bars = await deps.prices.service.sessionBars([
          ...new Set([...openAssetIds(series), ...(chosen ? [chosen.assetId] : [])]),
        ]);
        series = await seriesFor(request.auth.id, id);
        const performance = performanceOf(series, horizon);
        const session = performance ? sessionChart(series, performance, bars) : null;
        const b = await benchmark(performance);
        return {
          performance,
          session,
          benchmark: b && {
            ...b.view,
            session:
              session && performance && chosen
                ? benchmarkSession(
                    b.input,
                    b.line,
                    performance.start,
                    series.session,
                    bars.get(chosen.assetId) ?? [],
                    session.points.map((x) => x.at),
                  )
                : null,
          },
        };
      },
    );
  };
}
