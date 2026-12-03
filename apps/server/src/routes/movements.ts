import { computePosition, dec, priceFactor, toDecimalString } from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { AssetType } from "../db/schema.ts";
import {
  AssetTypeEnum,
  conflict,
  groupOfBody,
  MovementBody,
  MovementTypeEnum,
  movementStore,
  TaxKindEnum,
} from "../movement-store.ts";
import { planIdsOf } from "../plans.ts";
import { movementsOf, quantityProblem } from "../positions.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

export const Movement = z
  .object({
    id: z.number().int(),
    portfolioId: z.number().int(),
    portfolioName: z.string(),
    assetId: z.number().int().nullable().describe("Null only for a tax not tied to a security"),
    assetName: z.string().nullable(),
    assetType: AssetTypeEnum.nullable(),
    type: MovementTypeEnum,
    date: CalendarDate,
    currency: z.string(),
    fxRate: Decimal.describe("Units of currency per 1 EUR; 1 for EUR"),
    quantity: Decimal.nullable().describe("Trades: units, or nominal for bonds"),
    price: Decimal.nullable().describe(
      "Trades: unit price in the movement currency, or % of nominal",
    ),
    fees: Decimal.nullable().describe("Trades: EUR"),
    accruedInterest: Decimal.nullable().describe("Bond trades: paid on a buy, received on a sell"),
    grossAmount: Decimal.nullable().describe("Dividend or coupon, movement currency"),
    taxWithheld: Decimal.nullable().describe("Dividend or coupon, movement currency"),
    splitNew: Decimal.nullable(),
    splitOld: Decimal.nullable(),
    taxKind: TaxKindEnum.nullable(),
    amount: Decimal.nullable().describe("Tax: EUR, negative for a credit"),
    cashEur: Decimal.nullable().describe(
      "Money in (+) or out (−) of the movement in EUR; null for a split",
    ),
    broker: z.string().nullable(),
    note: z.string().nullable(),
    generated: z.boolean().describe("Created by the server (a redemption at maturity)"),
    planIds: z
      .array(z.number().int())
      .describe("Savings plans the movement is linked to (closed ones included)"),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: "Movement" });

const Params = z.object({ id: Id });

export function movementRoutes(deps: { db: Db; now?: () => Date }): FastifyPluginAsyncZod {
  const { db } = deps;
  const { validate, values, groupsOf, portfoliosOf, dismissGenerated, guarded, dropLinks } =
    movementStore(db, deps.now);

  function select(ownerId: number) {
    return owned(db, ownerId)
      .movements()
      .leftJoin("assets", "assets.id", "movements.asset_id")
      .select([
        "movements.id",
        "movements.portfolio_id",
        "portfolios.name as portfolio_name",
        "movements.asset_id",
        "assets.name as asset_name",
        "assets.type as asset_type",
        "movements.type",
        "movements.date",
        "movements.currency",
        "movements.fx_rate",
        "movements.quantity",
        "movements.price",
        "movements.fees",
        "movements.accrued_interest",
        "movements.gross_amount",
        "movements.tax_withheld",
        "movements.split_new",
        "movements.split_old",
        "movements.tax_kind",
        "movements.amount",
        "movements.broker",
        "movements.note",
        "movements.generated",
        "movements.created_at",
        "movements.updated_at",
      ]);
  }

  type Row = Awaited<ReturnType<ReturnType<typeof select>["executeTakeFirstOrThrow"]>>;

  function cashEur(r: Row): string | null {
    const x = dec(r.fx_rate);
    switch (r.type) {
      case "buy":
      case "sell":
      case "redemption": {
        const f = priceFactor((r.asset_type ?? "stock") as AssetType);
        const gross = dec(r.quantity ?? "0")
          .times(dec(r.price ?? "0"))
          .times(f)
          .div(x);
        const accrued = dec(r.accrued_interest ?? "0").div(x);
        const fees = dec(r.fees ?? "0");
        return toDecimalString(
          r.type === "buy"
            ? gross.plus(fees).plus(accrued).negated()
            : gross.minus(fees).plus(accrued),
        );
      }
      case "dividend":
      case "coupon":
        return toDecimalString(
          dec(r.gross_amount ?? "0")
            .minus(dec(r.tax_withheld ?? "0"))
            .div(x),
        );
      case "tax":
        return toDecimalString(dec(r.amount ?? "0").negated());
      case "split":
        return null;
    }
  }

  const toApi = (r: Row, plans: ReadonlyMap<number, number[]>) => ({
    id: r.id,
    portfolioId: r.portfolio_id,
    portfolioName: r.portfolio_name,
    assetId: r.asset_id,
    assetName: r.asset_name,
    assetType: r.asset_type,
    type: r.type,
    date: r.date,
    currency: r.currency,
    fxRate: r.fx_rate,
    quantity: r.quantity,
    price: r.price,
    fees: r.fees,
    accruedInterest: r.accrued_interest,
    grossAmount: r.gross_amount,
    taxWithheld: r.tax_withheld,
    splitNew: r.split_new,
    splitOld: r.split_old,
    taxKind: r.tax_kind,
    amount: r.amount,
    cashEur: cashEur(r),
    broker: r.broker,
    note: r.note,
    generated: r.generated === 1,
    planIds: plans.get(r.id) ?? [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  return async (app) => {
    app.get(
      "/movements",
      {
        schema: {
          operationId: "listMovements",
          tags: ["movements"],
          querystring: z.object({
            portfolioId: Id.optional(),
            assetId: Id.optional(),
            type: MovementTypeEnum.optional(),
            broker: z.string().optional(),
            year: z.coerce.number().int().min(1900).max(9999).optional(),
            linked: z
              .enum(["true", "false"])
              .optional()
              .describe("Linked or not to the active savings plan of the movement's portfolio"),
          }),
          response: { 200: z.array(Movement), 401: ApiError },
        },
      },
      async (request) => {
        const f = request.query;
        let q = select(request.auth.id);
        if (f.portfolioId) q = q.where("movements.portfolio_id", "=", f.portfolioId);
        if (f.assetId) q = q.where("movements.asset_id", "=", f.assetId);
        if (f.type) q = q.where("movements.type", "=", f.type);
        if (f.broker) q = q.where("movements.broker", "=", f.broker);
        if (f.year) {
          q = q
            .where("movements.date", ">=", `${f.year}-01-01`)
            .where("movements.date", "<=", `${f.year}-12-31`);
        }
        if (f.linked) {
          q = q.where((eb) => {
            const linked = eb.exists(
              eb
                .selectFrom("plan_links")
                .innerJoin("plans", "plans.id", "plan_links.plan_id")
                .select("plan_links.movement_id")
                .whereRef("plan_links.movement_id", "=", "movements.id")
                .where("plans.state", "=", "active"),
            );
            return f.linked === "true" ? linked : eb.not(linked);
          });
        }
        const rows = await q
          .orderBy("movements.date", "desc")
          .orderBy("movements.id", "desc")
          .execute();
        const plans = await planIdsOf(db, request.auth.id);
        return rows.map((r) => toApi(r, plans));
      },
    );

    app.get(
      "/movements/brokers",
      {
        schema: {
          operationId: "listBrokerLabels",
          summary: "Broker labels the user has already used",
          tags: ["movements"],
          response: { 200: z.array(z.string()), 401: ApiError },
        },
      },
      async (request) => {
        const rows = await owned(db, request.auth.id)
          .movements()
          .select("movements.broker")
          .where("movements.broker", "is not", null)
          .distinct()
          .orderBy("movements.broker")
          .execute();
        return rows.map((r) => r.broker as string);
      },
    );

    app.get(
      "/movements/holding",
      {
        schema: {
          operationId: "getHolding",
          summary:
            "Quantity and cost held at the end of the day before `date`, for the form's suggestions",
          tags: ["movements"],
          querystring: z.object({
            portfolioId: Id,
            assetId: Id,
            date: CalendarDate,
            excludeId: Id.optional().describe("The movement being edited"),
          }),
          response: {
            200: z
              .object({ quantity: Decimal, totalCost: Decimal, averagePrice: Decimal })
              .meta({ id: "Holding" }),
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const o = owned(db, request.auth.id);
        if (!(await o.ownsPortfolio(q.portfolioId))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const asset = await o
          .assets()
          .select("assets.type")
          .where("assets.id", "=", q.assetId)
          .executeTakeFirst();
        if (!asset) return reply.code(404).send({ error: "asset_not_found" });
        const before = (await movementsOf(db, q.portfolioId, q.assetId)).filter(
          (m) => m.date < q.date && m.id !== q.excludeId,
        );
        // Leaving out the edited movement can break a later one (it was the buy a sell needs).
        const problem = quantityProblem(asset.type, before);
        if (problem) return reply.code(409).send(conflict(problem));
        const { state } = computePosition(asset.type, before);
        return {
          quantity: state.quantity,
          totalCost: state.totalCost,
          averagePrice: state.averagePrice,
        };
      },
    );

    app.get(
      "/movements/:id",
      {
        schema: {
          operationId: "getMovement",
          tags: ["movements"],
          params: Params,
          response: { 200: Movement, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const row = await select(request.auth.id)
          .where("movements.id", "=", request.params.id)
          .executeTakeFirst();
        if (!row) return reply.code(404).send({ error: "movement_not_found" });
        return toApi(row, await planIdsOf(db, request.auth.id, [row.id]));
      },
    );

    app.post(
      "/movements",
      {
        schema: {
          operationId: "createMovement",
          tags: ["movements"],
          body: MovementBody,
          response: { 201: Movement, 400: ApiError, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const b = request.body;
        const v = await validate(ownerId, b);
        if (!v.ok) return reply.code(v.status).send(v.body);
        const now = new Date().toISOString();
        const row = { ...(await values(b)), created_at: now, updated_at: now };
        const out = await guarded(
          async () => [b.portfolioId],
          async (trx) => {
            const r = await trx
              .insertInto("movements")
              .values(row)
              .returning("id")
              .executeTakeFirstOrThrow();
            return { result: r.id, groups: groupOfBody(b) };
          },
        );
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        const created = await select(ownerId)
          .where("movements.id", "=", out.result)
          .executeTakeFirstOrThrow();
        return reply.code(201).send(toApi(created, new Map()));
      },
    );

    app.put(
      "/movements/:id",
      {
        schema: {
          operationId: "updateMovement",
          summary: "Replace a movement; it may move to another portfolio or asset",
          tags: ["movements"],
          params: Params,
          body: MovementBody,
          response: { 200: Movement, 400: ApiError, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        if (!(await owned(db, ownerId).ownsMovement(id))) {
          return reply.code(404).send({ error: "movement_not_found" });
        }
        const b = request.body;
        const v = await validate(ownerId, b);
        if (!v.ok) return reply.code(v.status).send(v.body);
        const row = await values(b);
        const out = await guarded(
          async (trx) => [...(await portfoliosOf(trx, [id])), b.portfolioId],
          async (trx) => {
            const old = await groupsOf(trx, [id]);
            // An edited generated redemption becomes the user's and is not generated again.
            await dismissGenerated(trx, [id]);
            await dropLinks(trx, id, {
              portfolioId: b.portfolioId,
              assetId: b.assetId,
              type: b.type,
            });
            await trx
              .updateTable("movements")
              .set({ ...row, generated: 0, updated_at: new Date().toISOString() })
              .where("id", "=", id)
              .execute();
            return { result: id, groups: [...old, ...groupOfBody(b)] };
          },
        );
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        const updated = await select(ownerId)
          .where("movements.id", "=", id)
          .executeTakeFirstOrThrow();
        return toApi(updated, await planIdsOf(db, ownerId, [id]));
      },
    );

    const Ids = z.array(z.number().int().positive()).min(1).max(1000);

    /** Every id must be one of the owner's movements; otherwise the whole request is refused. */
    async function allOwned(ownerId: number, ids: readonly number[]) {
      const rows = await owned(db, ownerId)
        .movements()
        .select("movements.id")
        .where("movements.id", "in", ids)
        .execute();
      return rows.length === new Set(ids).size;
    }

    app.post(
      "/movements/move",
      {
        schema: {
          operationId: "moveMovements",
          summary: "Move movements to another portfolio, all or none",
          tags: ["movements"],
          body: z.object({ ids: Ids, portfolioId: z.number().int().positive() }),
          response: {
            200: z.object({ moved: z.number().int() }),
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { ids, portfolioId } = request.body;
        if (!(await owned(db, ownerId).ownsPortfolio(portfolioId))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        if (!(await allOwned(ownerId, ids))) {
          return reply.code(404).send({ error: "movement_not_found" });
        }
        const out = await guarded(
          async (trx) => [...(await portfoliosOf(trx, ids)), portfolioId],
          async (trx) => {
            const old = await groupsOf(trx, ids);
            // A moved generated redemption becomes the user's, as an edited one does.
            await dismissGenerated(trx, ids);
            // A movement that changes portfolio leaves its plans (domain.md).
            await trx
              .deleteFrom("plan_links")
              .where("movement_id", "in", ids)
              .where("portfolio_id", "<>", portfolioId)
              .execute();
            await trx
              .updateTable("movements")
              .set({
                portfolio_id: portfolioId,
                generated: 0,
                updated_at: new Date().toISOString(),
              })
              .where("id", "in", ids)
              .execute();
            const moved = old.map((g) => ({ portfolioId, assetId: g.assetId }));
            return { result: ids.length, groups: [...old, ...moved] };
          },
        );
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        return { moved: out.result };
      },
    );

    app.post(
      "/movements/delete",
      {
        schema: {
          operationId: "deleteMovements",
          summary: "Delete several movements, all or none",
          tags: ["movements"],
          body: z.object({ ids: Ids }),
          response: {
            200: z.object({ deleted: z.number().int() }),
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const { ids } = request.body;
        if (!(await allOwned(request.auth.id, ids))) {
          return reply.code(404).send({ error: "movement_not_found" });
        }
        const out = await guarded(
          (trx) => portfoliosOf(trx, ids),
          async (trx) => {
            const old = await groupsOf(trx, ids);
            await dismissGenerated(trx, ids);
            await trx.deleteFrom("movements").where("id", "in", ids).execute();
            return { result: ids.length, groups: old };
          },
        );
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        return { deleted: out.result };
      },
    );

    app.delete(
      "/movements/:id",
      {
        schema: {
          operationId: "deleteMovement",
          tags: ["movements"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        if (!(await owned(db, ownerId).ownsMovement(id))) {
          return reply.code(404).send({ error: "movement_not_found" });
        }
        const out = await guarded(
          (trx) => portfoliosOf(trx, [id]),
          async (trx) => {
            const old = await groupsOf(trx, [id]);
            await dismissGenerated(trx, [id]);
            await trx.deleteFrom("movements").where("id", "=", id).execute();
            return { result: id, groups: old };
          },
        );
        if ("conflict" in out) return reply.code(409).send(out.conflict);
        return reply.code(204).send(null);
      },
    );
  };
}
