import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { benchmarkIds } from "../benchmark.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { Prices } from "../prices/index.ts";
import { ApiError } from "./common.ts";

export function priceRoutes(deps: { db: Db; prices: Prices }): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/prices/refresh",
      {
        schema: {
          operationId: "refreshPrices",
          summary: "Fetch the latest prices of the user's assets now",
          tags: ["prices"],
          response: { 204: z.null(), 401: ApiError },
        },
      },
      async (request, reply) => {
        const rows = await owned(deps.db, request.auth.id)
          .movements()
          .innerJoin("assets", "assets.id", "movements.asset_id")
          .select("assets.id")
          .where("assets.price_provider", "<>", "manual")
          .distinct()
          .execute();
        const ids = new Set([
          ...rows.map((r) => r.id),
          ...(await benchmarkIds(deps.db, request.auth.id)),
        ]);
        await deps.prices.service.refreshNow([...ids]);
        return reply.code(204).send(null);
      },
    );
  };
}
