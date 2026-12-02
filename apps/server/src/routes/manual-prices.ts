import { dec, isDecimalString } from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { Database } from "../db/schema.ts";
import { romeDate, sessionClose } from "../prices/time.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const ManualPrice = z
  .object({
    date: CalendarDate,
    price: Decimal.describe("In the asset currency, or % of nominal for bonds"),
  })
  .meta({ id: "ManualPrice" });

/**
 * Manual prices (concept "Prices"): for an asset entered by hand, which belongs to its creator,
 * the user enters dated prices. They live in daily_prices like provider closes, and the latest
 * one becomes the asset's latest price, so valuation treats them like any other provider.
 */
export function manualPriceRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  const { db } = deps;

  /** Only the creator of a manual asset may price it; anything else is "not found". */
  async function ownManual(ownerId: number, assetId: number) {
    const row = await db
      .selectFrom("assets")
      .select("id")
      .where("id", "=", assetId)
      .where("owner_id", "=", ownerId)
      .where("price_provider", "=", "manual")
      .executeTakeFirst();
    return row !== undefined;
  }

  /** latest_prices follows the newest manual price. */
  async function refreshLatest(trx: Kysely<Database>, assetId: number) {
    const last = await trx
      .selectFrom("daily_prices")
      .select(["date", "close"])
      .where("asset_id", "=", assetId)
      .orderBy("date", "desc")
      .limit(1)
      .executeTakeFirst();
    if (!last) {
      await trx.deleteFrom("latest_prices").where("asset_id", "=", assetId).execute();
      return;
    }
    const row = {
      price: last.close,
      as_of: sessionClose(last.date),
      fetched_at: new Date().toISOString(),
    };
    await trx
      .insertInto("latest_prices")
      .values({ asset_id: assetId, ...row })
      .onConflict((oc) => oc.column("asset_id").doUpdateSet(row))
      .execute();
  }

  return async (app) => {
    app.get(
      "/assets/:id/prices",
      {
        schema: {
          operationId: "listManualPrices",
          summary: "Dated prices of an asset entered by hand, newest first",
          tags: ["assets"],
          params: z.object({ id: Id }),
          response: { 200: z.array(ManualPrice), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        if (!(await owned(db, request.auth.id).canUseAsset(id))) {
          return reply.code(404).send({ error: "asset_not_found" });
        }
        const rows = await db
          .selectFrom("daily_prices")
          .select(["date", "close"])
          .where("asset_id", "=", id)
          .orderBy("date", "desc")
          .limit(100)
          .execute();
        return rows.map((r) => ({ date: r.date, price: r.close }));
      },
    );

    app.put(
      "/assets/:id/prices/:date",
      {
        schema: {
          operationId: "setManualPrice",
          summary: "Enter or replace the manual price of a date",
          tags: ["assets"],
          params: z.object({ id: Id, date: CalendarDate }),
          body: z.object({
            price: Decimal.refine(
              (v) => isDecimalString(v) && dec(v).greaterThan(0),
              "must be > 0",
            ),
          }),
          response: { 200: ManualPrice, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const { id, date } = request.params;
        if (!(await ownManual(request.auth.id, id))) {
          return reply.code(404).send({ error: "manual_asset_not_found" });
        }
        if (date > romeDate(new Date())) return reply.code(400).send({ error: "date_in_future" });
        const { price } = request.body;
        await db.transaction().execute(async (trx) => {
          await trx
            .insertInto("daily_prices")
            .values({ asset_id: id, date, close: price })
            .onConflict((oc) => oc.columns(["asset_id", "date"]).doUpdateSet({ close: price }))
            .execute();
          await refreshLatest(trx, id);
        });
        return { date, price };
      },
    );

    app.delete(
      "/assets/:id/prices/:date",
      {
        schema: {
          operationId: "deleteManualPrice",
          tags: ["assets"],
          params: z.object({ id: Id, date: CalendarDate }),
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const { id, date } = request.params;
        if (!(await ownManual(request.auth.id, id))) {
          return reply.code(404).send({ error: "manual_asset_not_found" });
        }
        await db.transaction().execute(async (trx) => {
          await trx
            .deleteFrom("daily_prices")
            .where("asset_id", "=", id)
            .where("date", "=", date)
            .execute();
          await refreshLatest(trx, id);
        });
        return reply.code(204).send(null);
      },
    );
  };
}
