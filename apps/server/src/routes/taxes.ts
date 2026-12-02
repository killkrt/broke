import { dec, toDecimalString } from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const TaxRow = z
  .object({
    movementId: z.number().int(),
    date: CalendarDate,
    kind: z
      .enum(["capital_gain", "withholding", "stamp_duty", "other"])
      .describe("Withholding on a dividend or coupon is `withholding`"),
    amount: Decimal.describe("EUR; negative for a tax credit"),
    source: z.enum(["tax", "dividend", "coupon"]),
    portfolioId: z.number().int(),
    portfolioName: z.string(),
    assetName: z.string().nullable(),
  })
  .meta({ id: "TaxRow" });

/**
 * The tax register (domain.md "Taxes paid"): tax movements plus the withholding on every dividend
 * and coupon, in EUR at each movement's rate. Newest first; totals are summed by the client.
 */
export function taxRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/taxes",
      {
        schema: {
          operationId: "listTaxes",
          tags: ["taxes"],
          querystring: z.object({ portfolioId: Id.optional() }),
          response: { 200: z.array(TaxRow), 401: ApiError },
        },
      },
      async (request) => {
        let q = owned(deps.db, request.auth.id)
          .movements()
          .leftJoin("assets", "assets.id", "movements.asset_id")
          .select([
            "movements.id",
            "movements.date",
            "movements.type",
            "movements.tax_kind",
            "movements.amount",
            "movements.tax_withheld",
            "movements.fx_rate",
            "movements.portfolio_id",
            "portfolios.name as portfolio_name",
            "assets.name as asset_name",
          ])
          .where((eb) =>
            eb.or([
              eb("movements.type", "=", "tax"),
              eb.and([
                eb("movements.type", "in", ["dividend", "coupon"]),
                eb("movements.tax_withheld", "is not", null),
              ]),
            ]),
          );
        if (request.query.portfolioId) {
          q = q.where("movements.portfolio_id", "=", request.query.portfolioId);
        }
        const rows = await q
          .orderBy("movements.date", "desc")
          .orderBy("movements.id", "desc")
          .execute();
        return rows
          .map((r) => {
            const isTax = r.type === "tax";
            const amount = isTax
              ? dec(r.amount ?? "0")
              : dec(r.tax_withheld ?? "0").div(dec(r.fx_rate));
            return {
              movementId: r.id,
              date: r.date,
              kind: isTax ? (r.tax_kind ?? "other") : ("withholding" as const),
              amount: toDecimalString(amount),
              source: r.type as "tax" | "dividend" | "coupon",
              portfolioId: r.portfolio_id,
              portfolioName: r.portfolio_name,
              assetName: r.asset_name,
            };
          })
          .filter((r) => r.source === "tax" || !dec(r.amount).isZero());
      },
    );
  };
}
