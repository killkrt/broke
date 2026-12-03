import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  benchmarkOf,
  indexAsset,
  PRESETS,
  searchBenchmarks,
  securityAsset,
  setBenchmark,
} from "../benchmark.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { Prices } from "../prices/index.ts";
import { ISIN_PATTERN } from "../prices/search.ts";
import { ApiError, Id } from "./common.ts";

const EntityValue = z.string().regex(/^\d{1,12}$/);

const Benchmark = z
  .object({
    assetId: z.number().int(),
    name: z.string(),
    ticker: z.string().nullable(),
    isIndex: z.boolean(),
  })
  .meta({ id: "Benchmark" });

const Candidate = z
  .object({
    kind: z.enum(["index", "security"]),
    name: z.string(),
    ticker: z.string().nullable(),
    isin: z.string().nullable(),
    type: z.enum(["stock", "etf", "etc_etn", "bond", "crypto"]).nullable(),
    entityValue: z.string().nullable(),
    assetId: z.number().int().nullable(),
  })
  .meta({ id: "BenchmarkCandidate" });

const Body = z
  .union([
    z.object({ assetId: z.number().int().positive() }),
    z.object({ index: EntityValue }),
    z.object({ isin: z.string().regex(ISIN_PATTERN) }),
  ])
  .meta({ id: "BenchmarkBody", description: "A known asset, an index, or a security by ISIN" });

/** Without a portfolio: the Total. */
const Scope = z.object({ portfolioId: Id.optional() });

export function benchmarkRoutes(deps: { db: Db; prices: Prices }): FastifyPluginAsyncZod {
  const { db, prices } = deps;

  /** Whether the portfolio, if any, is the user's. */
  const allowed = async (ownerId: number, q: z.infer<typeof Scope>) =>
    q.portfolioId === undefined || owned(db, ownerId).ownsPortfolio(q.portfolioId);

  return async (app) => {
    app.get(
      "/benchmark",
      {
        schema: {
          operationId: "getBenchmark",
          summary: "Benchmark of a portfolio (or of the Total) and the ready-made indices",
          tags: ["analysis"],
          querystring: Scope,
          response: {
            200: z.object({
              benchmark: Benchmark.nullable(),
              presets: z.array(
                z.object({
                  name: z.string(),
                  entityValue: z.string(),
                  dividends: z.boolean().describe("The level includes reinvested dividends"),
                }),
              ),
            }),
            401: ApiError,
            404: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        if (!(await allowed(ownerId, request.query))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        return {
          benchmark: await benchmarkOf(db, ownerId, request.query.portfolioId ?? null),
          presets: [...PRESETS],
        };
      },
    );

    app.get(
      "/benchmark/search",
      {
        schema: {
          operationId: "searchBenchmarks",
          summary: "Indices, ETFs and shares to compare with",
          tags: ["analysis"],
          querystring: z.object({ q: z.string().trim().min(2).max(100) }),
          response: { 200: z.array(Candidate), 401: ApiError, 502: ApiError },
        },
      },
      async (request, reply) => {
        try {
          return await searchBenchmarks(db, prices, request.auth.id, request.query.q);
        } catch (error) {
          request.log.warn({ err: String(error) }, "benchmark search failed");
          return reply.code(502).send({ error: "search_unavailable" });
        }
      },
    );

    app.put(
      "/benchmark",
      {
        schema: {
          operationId: "setBenchmark",
          tags: ["analysis"],
          querystring: Scope,
          body: Body,
          response: {
            200: Benchmark,
            400: ApiError,
            401: ApiError,
            404: ApiError,
            422: ApiError,
            502: ApiError,
          },
        },
      },
      async (request, reply) => {
        const b = request.body;
        const ownerId = request.auth.id;
        if (!(await allowed(ownerId, request.query))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const portfolioId = request.query.portfolioId ?? null;
        let id: number | null;
        if ("assetId" in b) {
          const asset = await owned(db, ownerId)
            .assets()
            .select(["assets.id", "assets.type"])
            .where("assets.id", "=", b.assetId)
            .executeTakeFirst();
          if (!asset) return reply.code(404).send({ error: "asset_not_found" });
          id = asset.type === "bond" ? null : asset.id;
        } else {
          try {
            id =
              "index" in b
                ? await indexAsset(db, prices, b.index)
                : await securityAsset(db, prices, ownerId, b.isin);
          } catch (error) {
            request.log.warn({ err: String(error) }, "benchmark not resolved");
            return reply.code(502).send({ error: "search_unavailable" });
          }
        }
        if (id === null) return reply.code(422).send({ error: "price_source_unavailable" });
        await setBenchmark(db, ownerId, portfolioId, id);
        try {
          await prices.service.refreshLatestOf(id);
        } catch (error) {
          request.log.warn({ assetId: id, err: String(error) }, "latest price failed");
        }
        // The chart asked for right after this answer should find the line.
        await prices.service.ensureHistoryOf(id);
        const chosen = await benchmarkOf(db, ownerId, portfolioId);
        if (!chosen) throw new Error("benchmark not saved");
        return chosen;
      },
    );

    app.delete(
      "/benchmark",
      {
        schema: {
          operationId: "removeBenchmark",
          tags: ["analysis"],
          querystring: Scope,
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        if (!(await allowed(request.auth.id, request.query))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        await setBenchmark(db, request.auth.id, request.query.portfolioId ?? null, null);
        return reply.code(204).send(null);
      },
    );
  };
}
