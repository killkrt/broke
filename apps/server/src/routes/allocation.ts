import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { allocationOf } from "../allocation.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { ApiError, Decimal, Id } from "./common.ts";

const share = <T extends z.ZodType<string>>(key: T) =>
  z.object({
    key,
    value: Decimal.describe("EUR"),
    share: Decimal.describe("Fraction of the total: 0.25 is 25%"),
  });

const Allocation = z
  .object({
    total: Decimal,
    byClass: z
      .array(
        share(z.enum(["equity", "bond", "commodity", "crypto", "cash", "other", "unassigned"])),
      )
      .describe(
        "Asset classes: ETFs split by what they hold; unassigned: ETFs whose mix is unknown (domain.md)",
      ),
    byType: z.array(share(z.enum(["stock", "etf", "etc_etn", "bond", "crypto"]))),
    byCurrency: z.array(share(z.string())).describe("Currency each security is quoted in"),
    bySecurity: z.array(
      share(z.string()).extend({
        assetId: z.number().int(),
        name: z.string(),
        ticker: z.string().nullable(),
      }),
    ),
    byArea: z
      .array(
        share(
          z.enum([
            "north_america",
            "latin_america",
            "europe",
            "asia_pacific",
            "middle_east_africa",
            "other",
            "unassigned",
          ]),
        ).extend({
          countries: z.array(share(z.string())).describe("ISO 3166-1 alpha-2 codes"),
        }),
      )
      .describe("unassigned: securities without country data, and every ETC/ETN"),
  })
  .meta({ id: "Allocation" });

export function allocationRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/allocation",
      {
        schema: {
          operationId: "getAllocation",
          summary: "Breakdown of the value of one portfolio or of all (Total)",
          tags: ["analysis"],
          querystring: z.object({ portfolioId: Id.optional() }),
          response: { 200: Allocation, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const id = request.query.portfolioId ?? null;
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        return allocationOf(deps.db, request.auth.id, id);
      },
    );
  };
}
