import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { overview } from "../overview.ts";
import { ApiError, Decimal, Id } from "./common.ts";

const PositionView = z
  .object({
    assetId: z.number().int(),
    name: z.string(),
    ticker: z.string().nullable(),
    isin: z.string().nullable(),
    type: z.enum(["stock", "etf", "etc_etn", "bond", "crypto"]),
    currency: z.string(),
    quantity: Decimal,
    totalCost: Decimal.describe("Invested capital of the position, EUR"),
    averagePrice: Decimal.describe("EUR per unit, or % of nominal for bonds"),
    price: Decimal.describe("In the asset currency, or % of nominal for bonds"),
    priceAsOf: z.iso.datetime().nullable(),
    priceSource: z
      .enum(["latest", "close", "manual", "trade"])
      .describe(
        "latest: provider quote; close: last daily close; manual: entered by the user; trade: price of the latest movement",
      ),
    fxRate: Decimal,
    value: Decimal,
    gain: Decimal,
    gainPercent: Decimal.describe("Fraction: 0.2019 is 20.19%"),
    realisedGain: Decimal,
    incomeReceived: Decimal.describe("Net dividends and coupons plus accrued interest, EUR"),
    taxWithheld: Decimal.describe("Withholding on its dividends and coupons, EUR"),
    taxClass: z.enum(["standard", "government"]),
    latentTax: Decimal.describe(
      "Estimated tax on its unrealised gain, per portfolio without offsetting losses, EUR",
    ),
  })
  .meta({ id: "PositionView" });

const Overview = z
  .object({
    value: Decimal,
    investedCapital: Decimal,
    netDeposits: Decimal,
    gain: Decimal,
    gainPercent: Decimal,
    totalGain: Decimal.describe("Value − net deposits + income received, EUR"),
    totalGainPercent: Decimal.nullable().describe(
      "Total gain over net deposits; null when they are 0 or less",
    ),
    realisedGain: Decimal,
    realisedPercent: Decimal.nullable().describe(
      "Realised gain over the cost of what was sold; null when nothing was sold",
    ),
    incomeReceived: Decimal.describe("Net dividends and coupons plus accrued interest, EUR"),
    incomeThisYear: Decimal.describe("Income received in the current calendar year, EUR"),
    taxesPaid: Decimal.describe("Tax movements plus tax withheld on income, EUR"),
    latentTax: Decimal.describe("Estimated tax on unrealised gains, EUR"),
    pricesAsOf: z.iso.datetime().nullable(),
    positions: z.array(PositionView),
    closedPositions: z
      .array(PositionView)
      .describe("Nothing held any more: realised gain, income and withholding only"),
    portfolios: z.array(
      z.object({
        id: z.number().int(),
        name: z.string(),
        value: Decimal,
        investedCapital: Decimal,
        gain: Decimal,
        gainPercent: Decimal,
        positionCount: z.number().int(),
      }),
    ),
  })
  .meta({ id: "Overview" });

export function overviewRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/overview",
      {
        schema: {
          operationId: "getOverview",
          summary: "Value, invested capital, gain and positions of one portfolio or of all (Total)",
          tags: ["overview"],
          querystring: z.object({ portfolioId: Id.optional() }),
          response: { 200: Overview, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const id = request.query.portfolioId ?? null;
        if (id !== null && !(await owned(deps.db, request.auth.id).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        return overview(deps.db, request.auth.id, id);
      },
    );
  };
}
