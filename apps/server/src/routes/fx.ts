import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import type { Prices } from "../prices/index.ts";
import { ApiError, CalendarDate, Decimal } from "./common.ts";

export function fxRoutes(deps: { db: Db; prices: Prices }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/fx/:currency",
      {
        schema: {
          operationId: "getFxRate",
          summary: "ECB rate (units per 1 EUR) on the date or the last day before it",
          tags: ["prices"],
          params: z.object({ currency: z.string().regex(/^[A-Z]{3}$/) }),
          querystring: z.object({ date: CalendarDate }),
          response: {
            200: z
              .object({ currency: z.string(), date: CalendarDate, rate: Decimal })
              .meta({ id: "FxRate" }),
            401: ApiError,
            404: ApiError,
          },
        },
      },
      async (request, reply) => {
        const { currency } = request.params;
        if (currency === "EUR") return { currency, date: request.query.date, rate: "1" };
        const find = () =>
          deps.db
            .selectFrom("fx_rates")
            .select(["date", "rate"])
            .where("currency", "=", currency)
            .where("date", "<=", request.query.date)
            .orderBy("date", "desc")
            .limit(1)
            .executeTakeFirst();
        let row = await find();
        if (!row) {
          // First use of this currency: download its ECB history now.
          await deps.prices.service.refreshFx([currency]).catch((error) => {
            request.log.warn({ currency, err: String(error) }, "fx download failed");
          });
          row = await find();
        }
        if (!row) return reply.code(404).send({ error: "fx_rate_not_found" });
        return { currency, date: row.date, rate: row.rate };
      },
    );
  };
}
