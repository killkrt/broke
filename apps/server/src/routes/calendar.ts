import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { calendarOf } from "../calendar.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { romeDate } from "../prices/time.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const Event = z
  .object({
    date: CalendarDate,
    kind: z.enum(["coupon", "dividend", "redemption"]),
    assetId: z.number().int(),
    name: z.string(),
    ticker: z.string().nullable(),
    gross: Decimal.describe("EUR, at today's rate"),
    withheld: Decimal,
    net: Decimal,
    estimate: z.boolean().describe("Projected from a dividend of the last 12 months"),
  })
  .meta({ id: "CalendarEvent" });

const Calendar = z
  .object({
    today: CalendarDate,
    receipts: z.array(Event).describe("Coupons and expected dividends of the next 12 months"),
    redemptions: z.array(Event).describe("Every bond maturity"),
    years: z
      .array(
        z.object({
          year: z.number().int(),
          dividends: Decimal.describe("Net, EUR, like every amount here"),
          coupons: Decimal,
          accrued: Decimal.describe("Accrued interest received minus paid"),
          total: Decimal,
        }),
      )
      .describe("Income received, newest year first"),
    months: z
      .array(
        z.object({
          month: z.string().describe("YYYY-MM"),
          dividends: Decimal.describe("Received, net; 0 after today's month"),
          coupons: Decimal,
          expected: Decimal.describe("Net receipts of the calendar; 0 before today's month"),
        }),
      )
      .describe("24 months, from 11 before today's to 12 after it; empty without movements"),
    received: Decimal.describe("Dividends and coupons of the twelve months up to today's, net"),
    expected: Decimal.describe("Net receipts expected in the next 12 months: an estimate"),
    yieldOnCost: Decimal.nullable().describe(
      "Expected over the invested capital; 0.03 is 3%; null when nothing is invested",
    ),
    yieldOnValue: Decimal.nullable().describe("Expected over the value"),
    maturities: z
      .array(
        z.object({
          year: z.number().int(),
          amount: Decimal.describe("Redemptions of the year, EUR at today's rate"),
          count: z.number().int(),
        }),
      )
      .describe("Every year from the first maturity to the last"),
  })
  .meta({ id: "Calendar" });

export function calendarRoutes(deps: { db: Db; now?: () => Date }): FastifyPluginAsyncZod {
  const now = deps.now ?? (() => new Date());
  return async (app) => {
    app.get(
      "/calendar",
      {
        schema: {
          operationId: "getCalendar",
          summary: "Upcoming receipts and maturities, and income per year",
          tags: ["analysis"],
          querystring: z.object({ portfolioId: Id.optional() }),
          response: { 200: Calendar, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const id = request.query.portfolioId ?? null;
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        return calendarOf(deps.db, request.auth.id, id, romeDate(now()));
      },
    );
  };
}
