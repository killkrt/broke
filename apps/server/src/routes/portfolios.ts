import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { ApiError, Id } from "./common.ts";

export const Portfolio = z
  .object({
    id: z.number().int(),
    name: z.string(),
    createdAt: z.iso.datetime(),
    movementCount: z.number().int(),
  })
  .meta({ id: "Portfolio" });

const PortfolioInput = z
  .object({ name: z.string().trim().min(1).max(80) })
  .meta({ id: "PortfolioBody" });

const Params = z.object({ id: Id });

export function portfolioRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  return async (app) => {
    const list = (ownerId: number) =>
      owned(deps.db, ownerId)
        .portfolios()
        .leftJoin("movements", "movements.portfolio_id", "portfolios.id")
        .select((eb) => [
          "portfolios.id",
          "portfolios.name",
          "portfolios.created_at",
          eb.fn.count<number>("movements.id").as("movementCount"),
        ])
        .groupBy("portfolios.id")
        .orderBy("portfolios.created_at")
        .orderBy("portfolios.id");

    const toApi = (r: { id: number; name: string; created_at: string; movementCount: number }) => ({
      id: r.id,
      name: r.name,
      createdAt: r.created_at,
      movementCount: Number(r.movementCount),
    });

    const nameTaken = async (ownerId: number, name: string, exceptId?: number) => {
      let q = owned(deps.db, ownerId)
        .portfolios()
        .select("portfolios.id")
        .where("portfolios.name", "=", name);
      if (exceptId !== undefined) q = q.where("portfolios.id", "<>", exceptId);
      return (await q.executeTakeFirst()) !== undefined;
    };

    app.get(
      "/portfolios",
      {
        schema: {
          operationId: "listPortfolios",
          tags: ["portfolios"],
          response: { 200: z.array(Portfolio), 401: ApiError },
        },
      },
      async (request) => (await list(request.auth.id).execute()).map(toApi),
    );

    app.post(
      "/portfolios",
      {
        schema: {
          operationId: "createPortfolio",
          tags: ["portfolios"],
          body: PortfolioInput,
          response: { 201: Portfolio, 401: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { name } = request.body;
        if (await nameTaken(ownerId, name)) {
          return reply.code(409).send({ error: "portfolio_name_taken", details: { name } });
        }
        const { id } = await deps.db
          .insertInto("portfolios")
          .values({ owner_id: ownerId, name, created_at: new Date().toISOString() })
          .returning("id")
          .executeTakeFirstOrThrow();
        const row = await list(ownerId).where("portfolios.id", "=", id).executeTakeFirstOrThrow();
        return reply.code(201).send(toApi(row));
      },
    );

    app.patch(
      "/portfolios/:id",
      {
        schema: {
          operationId: "renamePortfolio",
          tags: ["portfolios"],
          params: Params,
          body: PortfolioInput,
          response: { 200: Portfolio, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const { name } = request.body;
        if (!(await owned(deps.db, ownerId).ownsPortfolio(id))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        if (await nameTaken(ownerId, name, id)) {
          return reply.code(409).send({ error: "portfolio_name_taken", details: { name } });
        }
        await deps.db
          .updateTable("portfolios")
          .set({ name })
          .where("id", "=", id)
          .where("owner_id", "=", ownerId)
          .execute();
        return toApi(await list(ownerId).where("portfolios.id", "=", id).executeTakeFirstOrThrow());
      },
    );

    app.delete(
      "/portfolios/:id",
      {
        schema: {
          operationId: "deletePortfolio",
          tags: ["portfolios"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const row = await list(ownerId).where("portfolios.id", "=", id).executeTakeFirst();
        if (!row) return reply.code(404).send({ error: "portfolio_not_found" });
        const count = Number(row.movementCount);
        if (count > 0) {
          return reply.code(409).send({ error: "portfolio_has_movements", details: { count } });
        }
        await deps.db
          .deleteFrom("portfolios")
          .where("id", "=", id)
          .where("owner_id", "=", ownerId)
          .execute();
        return reply.code(204).send(null);
      },
    );
  };
}
