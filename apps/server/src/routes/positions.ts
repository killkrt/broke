import { type HorizonKind, horizonStart, positionsMap, priceChart, round } from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { SeriesCache } from "../performance.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

/** Charts about single securities (domain.md "Price and purchases of a security"). */

const PriceChart = z
  .object({
    unit: z
      .enum(["eur", "percent"])
      .describe("eur: per unit as units are today; percent: of nominal, for a bond"),
    points: z
      .array(
        z.object({
          date: CalendarDate,
          price: Decimal.nullable().describe("Null before any price is known"),
          average: Decimal.nullable().describe("Average cost; null while nothing is held"),
          stale: z.boolean().describe("The price is more than five weekdays older than the day"),
        }),
      )
      .describe("One per calendar day"),
    trades: z.array(
      z.object({
        date: CalendarDate,
        type: z.enum(["buy", "sell", "redemption"]),
        quantity: Decimal.describe("In units of today"),
        price: Decimal.describe("Its own price and rate, per unit of today; fees left out"),
      }),
    ),
  })
  .meta({ id: "PriceChart" });

const ChartQuery = z.object({
  assetId: Id,
  portfolioId: Id.optional().describe("One portfolio; every portfolio together when missing"),
  horizon: z.enum(["1m", "ytd", "1y", "max", "custom"]),
  from: CalendarDate.optional().describe("custom: the starting point is the close of this day"),
  to: CalendarDate.optional().describe("custom"),
});

const PositionsMap = z
  .object({
    start: CalendarDate.nullable().describe("The start of the horizon; null for max"),
    end: CalendarDate,
    cells: z
      .array(
        z.object({
          assetId: z.number().int(),
          name: z.string(),
          ticker: z.string().nullable(),
          value: Decimal.describe("EUR"),
          weight: Decimal.describe("Share of the value of all the cells; 0.25 is 25%"),
          return: Decimal.describe("TWR of the security over the horizon; 0.05 is 5%"),
          contribution: Decimal.describe("Its change over the horizon, EUR"),
        }),
      )
      .describe("Securities held now, largest value first"),
  })
  .meta({ id: "PositionsMap" });

const MapQuery = z.object({
  portfolioId: Id.optional(),
  horizon: z.enum(["1d", "1w", "1m", "ytd", "1y", "max"]),
});

export function positionRoutes(deps: { db: Db; series: SeriesCache }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/positions/map",
      {
        schema: {
          operationId: "getPositionsMap",
          summary: "Weight and return over a horizon of every security held",
          tags: ["analysis"],
          querystring: MapQuery,
          response: { 200: PositionsMap, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const id = request.query.portfolioId ?? null;
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const series = await deps.series(request.auth.id, id);
        const start = horizonStart(request.query.horizon, series.today, series.session);
        const days = series.positionDays();
        const assets = new Map(series.groups.map((g) => [String(g.asset.id), g.asset]));
        const cells = positionsMap(
          series.groups.map((g, i) => ({ security: String(g.asset.id), days: days[i] ?? [] })),
          start,
          series.today,
        );
        return {
          start,
          end: series.today,
          cells: cells.map((c) => ({
            assetId: Number(c.security),
            name: assets.get(c.security)?.name ?? "",
            ticker: assets.get(c.security)?.ticker ?? null,
            value: round(c.value, 2),
            weight: round(c.weight, 6),
            return: round(c.return, 6),
            contribution: round(c.contribution, 2),
          })),
        };
      },
    );

    app.get(
      "/positions/chart",
      {
        schema: {
          operationId: "getPositionChart",
          summary: "Price, average cost and trades of a security, in one portfolio or in all",
          tags: ["analysis"],
          querystring: ChartQuery,
          response: {
            200: z.object({
              chart: PriceChart.nullable().describe(
                "Null when the security has no movement there, or none by the end of the horizon",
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
        const positions = series.positions.filter(
          (_, i) => series.groups[i]?.asset.id === q.assetId,
        );
        const [start, end] =
          q.horizon === "custom"
            ? [q.from ?? null, q.to && q.to < series.today ? q.to : series.today]
            : [horizonStart(q.horizon as HorizonKind, series.today, series.session), series.today];
        const chart = priceChart(positions, start, end, series.today);
        if (!chart) return { chart: null };
        // Only drawn, but a crypto-asset may be worth a small fraction of a cent: eight decimals.
        const r8 = (v: string | null) => (v === null ? null : round(v, 8));
        return {
          chart: {
            unit: positions[0]?.type === "bond" ? ("percent" as const) : ("eur" as const),
            points: chart.points.map((p) => ({
              date: p.date,
              price: r8(p.price),
              average: r8(p.average),
              stale: p.stale,
            })),
            trades: chart.trades.map((t) => ({
              date: t.date,
              type: t.type,
              quantity: round(t.quantity, 8),
              price: round(t.price, 8),
            })),
          },
        };
      },
    );
  };
}
