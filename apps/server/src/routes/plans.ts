import {
  dec,
  isDecimalString,
  type PlanFigures,
  type PlanMonthRecord,
  planFigures,
  planMonths,
  planSeries,
} from "@broke/domain";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import { AssetTypeEnum } from "../movement-store.ts";
import {
  type DefinitionError,
  type DefinitionInput,
  planDefinition,
  writeDefinition,
} from "../plan-definition.ts";
import {
  activePlanRow,
  closePlan,
  type LoadedPlan,
  linkedIds,
  loadPlan,
  negativeIn,
  type PlanRow,
  planInput,
  planRow,
  recordEndedMonths,
} from "../plans.ts";
import { romeDate } from "../prices/time.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

/** Savings plans (domain.md "Savings plan (PAC)", D36). */

const Amount = Decimal.refine(
  (v) => isDecimalString(v) && dec(v).greaterThan(0) && /^\d+(\.\d{1,2})?$/.test(v),
  "must be > 0, at most 2 decimals",
);
const Percent = Decimal.refine(
  (v) =>
    isDecimalString(v) &&
    /^\d+(\.\d{1,2})?$/.test(v) &&
    dec(v).greaterThan(0) &&
    dec(v).lessThanOrEqualTo(100),
  "must be > 0 and <= 100, at most 2 decimals",
);

const PlanBody = z
  .object({
    target: Amount.describe("T, EUR"),
    targetDate: CalendarDate.describe("D; not before today when set or changed"),
    budget: Amount.nullable().default(null).describe("B, EUR per month; null without a budget"),
    classes: z
      .array(
        z.object({
          id: Id.nullable()
            .optional()
            .describe("An existing class keeps its id; none for a new one"),
          name: z.string().trim().min(1).max(80),
          weight: Percent.nullable().describe(
            "Percent of the plan; null: retired, or removed when none of its securities stays",
          ),
          securities: z
            .array(
              z.object({
                id: Id.nullable()
                  .optional()
                  .describe("An existing security keeps its id (its links follow it)"),
                assetId: z.number().int().positive(),
                share: Percent.nullable().describe(
                  "Percent of the class; null: retired (only for one with links, or retired)",
                ),
                fractional: z.boolean().default(false),
              }),
            )
            .max(100),
        }),
      )
      .max(50)
      .describe(
        "The whole definition in order. An existing security left out is retired when it has linked movements, removed otherwise; a class likewise",
      ),
  })
  .meta({ id: "PlanBody" });

const PlanStateEnum = z.enum(["active", "closed"]);

const PlanSummary = z
  .object({
    id: z.number().int(),
    portfolioId: z.number().int(),
    state: PlanStateEnum,
    target: Decimal,
    targetDate: CalendarDate,
    budget: Decimal.nullable(),
    createdOn: CalendarDate,
    closedOn: CalendarDate.nullable(),
    date: CalendarDate.describe("Today, or the closing date of a closed plan"),
    deposited: Decimal,
    value: Decimal,
    gain: Decimal,
    progress: Decimal.describe("Dep / T as a fraction, not capped"),
    reached: z.boolean(),
    late: z.boolean(),
    proposed: Decimal.nullable().describe("To buy this month, EUR; null for a closed plan"),
    notLinked: z.number().int().nullable().describe("Buys of this month not linked"),
  })
  .meta({ id: "PlanSummary" });

const PlanSecurityFigures = z
  .object({
    securityId: z.number().int(),
    assetId: z.number().int(),
    classId: z.number().int(),
    retired: z.boolean(),
    fractional: z.boolean(),
    units: Decimal,
    deposited: Decimal,
    price: Decimal.nullable().describe("EUR per unit today; null when there is none (flagged)"),
    value: Decimal,
    target: Decimal.describe("t_i, fraction"),
    targetUnits: Decimal,
    missing: Decimal,
    progress: Decimal.nullable(),
    weight: Decimal,
    difference: Decimal,
    held: Decimal.describe("The portfolio's own quantity"),
    noPrice: z.boolean(),
    moreThanHeld: z.boolean(),
    bought: Decimal.describe("Units of the linked buys of this month"),
    asked: Decimal,
    askedAmount: Decimal,
    toBuy: Decimal,
    toBuyCost: Decimal,
  })
  .meta({ id: "PlanSecurityFigures" });

const PlanClassFigures = z
  .object({
    classId: z.number().int(),
    name: z.string(),
    retired: z.boolean(),
    target: Decimal,
    deposited: Decimal,
    value: Decimal,
    gain: Decimal,
    weight: Decimal,
    difference: Decimal,
    proposed: Decimal,
  })
  .meta({ id: "PlanClassFigures" });

const PlanFiguresSchema = z
  .object({
    date: CalendarDate,
    closed: z.boolean(),
    deposited: Decimal,
    value: Decimal,
    gain: Decimal,
    gainPercent: Decimal.nullable(),
    progress: Decimal,
    reached: z.boolean(),
    late: z.boolean(),
    left: Decimal,
    monthsLeft: z.number().int(),
    requiredPerMonth: Decimal,
    capital: Decimal,
    securities: z.array(PlanSecurityFigures),
    classes: z.array(PlanClassFigures),
    thisMonth: z
      .object({
        invested: Decimal,
        proposed: Decimal,
        margin: Decimal.nullable(),
        budgetAlone: Decimal.nullable(),
        notLinked: z.number().int(),
      })
      .nullable(),
  })
  .meta({ id: "PlanFigures" });

const Plan = z
  .object({
    id: z.number().int(),
    portfolioId: z.number().int(),
    portfolioName: z.string(),
    state: PlanStateEnum,
    target: Decimal,
    targetDate: CalendarDate,
    budget: Decimal.nullable(),
    createdOn: CalendarDate,
    closedOn: CalendarDate.nullable(),
    classes: z.array(
      z.object({
        id: z.number().int(),
        name: z.string(),
        weight: Decimal.describe("Percent, 0 when retired"),
        retired: z.boolean(),
      }),
    ),
    securities: z.array(
      z.object({
        id: z.number().int(),
        classId: z.number().int(),
        assetId: z.number().int(),
        name: z.string(),
        ticker: z.string().nullable(),
        isin: z.string().nullable(),
        assetType: AssetTypeEnum,
        currency: z.string(),
        share: Decimal.describe("Percent of the class, 0 when retired"),
        fractional: z.boolean(),
        retired: z.boolean(),
        linked: z.number().int().describe("Linked movements"),
      }),
    ),
    figures: PlanFiguresSchema,
  })
  .meta({ id: "Plan" });

const Changed = z.object({ id: z.number().int(), assetId: z.number().int() });
const ChangedClass = z.object({ id: z.number().int(), name: z.string() });
const PlanUpdate = z
  .object({
    retired: z.object({ securities: z.array(Changed), classes: z.array(ChangedClass) }),
    removed: z.object({ securities: z.array(Changed), classes: z.array(ChangedClass) }),
    plan: Plan.nullable().describe("The saved plan; null for a dry run"),
  })
  .meta({ id: "PlanUpdate" });

const PlanMonthSchema = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    kind: z.enum(["before", "recorded", "live"]),
    fullyBought: z.boolean().nullable(),
    rows: z.array(
      z.object({
        assetId: z.number().int(),
        classId: z.number().int().nullable(),
        className: z.string().nullable(),
        asked: Decimal.nullable(),
        price: Decimal.nullable(),
        askedAmount: Decimal.nullable(),
        bought: Decimal,
        boughtCost: Decimal,
      }),
    ),
  })
  .meta({ id: "PlanMonth" });

const Point = z.object({ date: CalendarDate, amount: Decimal });
const PlanSeriesSchema = z
  .object({
    days: z.array(z.object({ date: CalendarDate, deposited: Decimal, value: Decimal })),
    gainPerMonth: z.array(z.object({ month: z.string(), date: CalendarDate, gain: Decimal })),
    projections: z.array(z.object({ kind: z.enum(["target", "budget"]), from: Point, to: Point })),
  })
  .meta({ id: "PlanSeries" });

const LinkRefusal = z.object({
  movementId: z.number().int(),
  code: z
    .enum(["not_a_trade", "not_in_plan", "other_portfolio"])
    .describe(
      "not_a_trade: not a buy or a sell; not_in_plan: not a security of the plan; other_portfolio: another portfolio",
    ),
});

const Params = z.object({ id: Id });

const n = Number;

function figuresToApi(f: PlanFigures) {
  return {
    ...f,
    securities: f.securities.map((x) => ({
      ...x,
      securityId: n(x.securityId),
      assetId: n(x.assetId),
      classId: n(x.classId),
    })),
    classes: f.classes.map((c) => ({ ...c, classId: n(c.classId) })),
  };
}

export function planRoutes(deps: { db: Db; now?: () => Date }): FastifyPluginAsyncZod {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const today = () => romeDate(now());

  /**
   * The owner's plan with its ended months recorded first (D36). Null when it is not the owner's.
   */
  async function readable(ownerId: number, id: number): Promise<LoadedPlan | null> {
    const day = today();
    return db.transaction().execute(async (trx) => {
      const row = await planRow(trx, ownerId, id);
      if (!row) return null;
      await recordEndedMonths(trx, row, day);
      return loadPlan(trx, (await planRow(trx, ownerId, id)) as PlanRow);
    });
  }

  async function detail(plan: LoadedPlan) {
    const { row } = plan;
    const input = await planInput(db, plan);
    const figures = planFigures(input, today());
    const portfolio = await db
      .selectFrom("portfolios")
      .select("name")
      .where("id", "=", row.portfolioId)
      .executeTakeFirstOrThrow();
    const assetIds = plan.securities.map((x) => x.assetId).concat(0);
    const assets = new Map(
      (
        await db
          .selectFrom("assets")
          .select(["id", "name", "ticker", "type", "quote_currency"])
          .where("id", "in", assetIds)
          .execute()
      ).map((a) => [a.id, a]),
    );
    const isins = await db
      .selectFrom("asset_isins")
      .selectAll()
      .where("asset_id", "in", assetIds)
      .orderBy("isin")
      .execute();
    const counts = new Map<number, number>();
    for (const r of await db
      .selectFrom("plan_links")
      .innerJoin("movements", "movements.id", "plan_links.movement_id")
      .select("movements.asset_id")
      .where("plan_links.plan_id", "=", row.id)
      .execute()) {
      if (r.asset_id !== null) counts.set(r.asset_id, (counts.get(r.asset_id) ?? 0) + 1);
    }
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      portfolioName: portfolio.name,
      state: row.state,
      target: row.target,
      targetDate: row.targetDate,
      budget: row.budget,
      createdOn: row.createdOn,
      closedOn: row.closedOn,
      classes: plan.classes.map((c) => ({
        id: c.id,
        name: c.name,
        weight: c.weight,
        retired: c.retired,
      })),
      securities: plan.securities.map((x) => {
        const a = assets.get(x.assetId);
        return {
          id: x.id,
          classId: x.classId,
          assetId: x.assetId,
          name: a?.name ?? "",
          ticker: a?.ticker ?? null,
          isin: isins.find((i) => i.asset_id === x.assetId)?.isin ?? null,
          assetType: a?.type ?? "etf",
          currency: a?.quote_currency ?? "EUR",
          share: x.share,
          fractional: x.fractional,
          retired: x.retired,
          linked: counts.get(x.assetId) ?? 0,
        };
      }),
      figures: figuresToApi(figures),
    };
  }

  async function summary(plan: LoadedPlan) {
    const { row } = plan;
    const f = planFigures(await planInput(db, plan), today());
    return {
      id: row.id,
      portfolioId: row.portfolioId,
      state: row.state,
      target: row.target,
      targetDate: row.targetDate,
      budget: row.budget,
      createdOn: row.createdOn,
      closedOn: row.closedOn,
      date: f.date,
      deposited: f.deposited,
      value: f.value,
      gain: f.gain,
      progress: f.progress,
      reached: f.reached,
      late: f.late,
      proposed: f.thisMonth?.proposed ?? null,
      notLinked: f.thisMonth?.notLinked ?? null,
    };
  }

  const refuse = (e: DefinitionError) => ({
    error: e.error,
    ...(e.details ? { details: e.details } : {}),
  });

  return async (app) => {
    app.get(
      "/portfolios/:id/plans",
      {
        schema: {
          operationId: "listPlans",
          summary: "The portfolio's plans, the active one first, with the figures of its card",
          tags: ["plans"],
          params: Params,
          response: { 200: z.array(PlanSummary), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const portfolioId = request.params.id;
        if (!(await owned(db, ownerId).ownsPortfolio(portfolioId))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const ids = await db
          .selectFrom("plans")
          .select("id")
          .where("owner_id", "=", ownerId)
          .where("portfolio_id", "=", portfolioId)
          .orderBy("state")
          .orderBy("closed_on", "desc")
          .orderBy("id", "desc")
          .execute();
        const out = [];
        for (const { id } of ids) {
          const plan = await readable(ownerId, id);
          if (plan) out.push(await summary(plan));
        }
        return out;
      },
    );

    app.post(
      "/portfolios/:id/plans",
      {
        schema: {
          operationId: "createPlan",
          tags: ["plans"],
          params: Params,
          body: PlanBody,
          response: { 201: Plan, 400: ApiError, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const portfolioId = request.params.id;
        if (!(await owned(db, ownerId).ownsPortfolio(portfolioId))) {
          return reply.code(404).send({ error: "portfolio_not_found" });
        }
        const day = today();
        const out = await db.transaction().execute(async (trx) => {
          if (await activePlanRow(trx, ownerId, portfolioId)) {
            return { status: 409 as const, body: { error: "plan_already_active" } };
          }
          const checked = await planDefinition(trx, ownerId, null, request.body, day);
          if ("error" in checked) return { status: checked.status, body: refuse(checked) };
          const at = new Date().toISOString();
          const { id } = await trx
            .insertInto("plans")
            .values({
              owner_id: ownerId,
              portfolio_id: portfolioId,
              state: "active",
              target: request.body.target,
              target_date: request.body.targetDate,
              budget: request.body.budget,
              created_on: day,
              created_at: at,
              updated_at: at,
            })
            .returning("id")
            .executeTakeFirstOrThrow();
          const row = (await planRow(trx, ownerId, id)) as PlanRow;
          await writeDefinition(trx, row, request.body, checked.classes, checked.outcome);
          return { status: 201 as const, id };
        });
        if (!("id" in out)) return reply.code(out.status).send(out.body);
        const plan = (await readable(ownerId, out.id)) as LoadedPlan;
        return reply.code(201).send(await detail(plan));
      },
    );

    app.get(
      "/plans/:id",
      {
        schema: {
          operationId: "getPlan",
          summary: "Definition, numbers, securities with their figures and flags, this month",
          tags: ["plans"],
          params: Params,
          response: { 200: Plan, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const plan = await readable(request.auth.id, request.params.id);
        if (!plan) return reply.code(404).send({ error: "plan_not_found" });
        return detail(plan);
      },
    );

    app.put(
      "/plans/:id",
      {
        schema: {
          operationId: "updatePlan",
          summary:
            "Replace the definition; with dryRun, only say what would be retired and removed",
          tags: ["plans"],
          params: Params,
          querystring: z.object({
            dryRun: z
              .enum(["true", "false"])
              .optional()
              .transform((v) => v === "true"),
          }),
          body: PlanBody,
          response: {
            200: PlanUpdate,
            400: ApiError,
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const day = today();
        const body: DefinitionInput = request.body;
        const out = await db.transaction().execute(async (trx) => {
          const row = await planRow(trx, ownerId, id);
          if (!row) return { status: 404 as const, body: { error: "plan_not_found" } };
          if (row.state !== "active")
            return { status: 409 as const, body: { error: "plan_closed" } };
          // The month that ended is recorded with the plan in force then, before the change.
          await recordEndedMonths(trx, row, day);
          const plan = await loadPlan(trx, row);
          const checked = await planDefinition(trx, ownerId, plan, body, day);
          if ("error" in checked) return { status: checked.status, body: refuse(checked) };
          if (!request.query.dryRun) {
            await writeDefinition(trx, row, body, checked.classes, checked.outcome);
          }
          return { status: 200 as const, outcome: checked.outcome };
        });
        if (!("outcome" in out)) return reply.code(out.status).send(out.body);
        const saved = request.query.dryRun ? null : await readable(ownerId, id);
        const { retired, removed } = out.outcome;
        return {
          retired: { securities: [...retired.securities], classes: [...retired.classes] },
          removed: { securities: [...removed.securities], classes: [...removed.classes] },
          plan: saved ? await detail(saved) : null,
        };
      },
    );

    app.post(
      "/plans/:id/close",
      {
        schema: {
          operationId: "closePlan",
          summary: "Close the plan today: it stays readable at this date, and a new one can start",
          tags: ["plans"],
          params: Params,
          response: { 200: Plan, 401: ApiError, 404: ApiError, 409: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const day = today();
        const error = await db.transaction().execute(async (trx) => {
          const row = await planRow(trx, ownerId, id);
          if (!row) return { status: 404 as const, error: "plan_not_found" };
          if (row.state !== "active") return { status: 409 as const, error: "plan_closed" };
          await closePlan(trx, row, day);
          return null;
        });
        if (error) return reply.code(error.status).send({ error: error.error });
        return detail((await readable(ownerId, id)) as LoadedPlan);
      },
    );

    app.delete(
      "/plans/:id",
      {
        schema: {
          operationId: "deletePlan",
          summary: "Delete the plan with its record and links; never a movement",
          tags: ["plans"],
          params: Params,
          response: { 204: z.null(), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const r = await db
          .deleteFrom("plans")
          .where("id", "=", request.params.id)
          .where("owner_id", "=", request.auth.id)
          .returning("id")
          .executeTakeFirst();
        if (!r) return reply.code(404).send({ error: "plan_not_found" });
        return reply.code(204).send(null);
      },
    );

    app.get(
      "/plans/:id/months",
      {
        schema: {
          operationId: "getPlanMonths",
          summary: "Month by month: asked and bought for each security, oldest first",
          tags: ["plans"],
          params: Params,
          response: { 200: z.array(PlanMonthSchema), 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const plan = await readable(request.auth.id, request.params.id);
        if (!plan) return reply.code(404).send({ error: "plan_not_found" });
        const records: PlanMonthRecord[] = (
          await db
            .selectFrom("plan_months")
            .selectAll()
            .where("plan_id", "=", plan.row.id)
            .orderBy("month")
            .execute()
        ).map((r) => ({
          month: r.month,
          assetId: r.asset_id,
          classId: r.class_id,
          className: r.class_name,
          askedUnits: r.asked_units,
          price: r.price,
          askedAmount: r.asked_amount,
        }));
        const months = planMonths(await planInput(db, plan), records, today());
        return months.map((m) => ({
          ...m,
          rows: m.rows.map((r) => ({
            ...r,
            assetId: n(r.assetId),
            classId: r.classId === null ? null : n(r.classId),
          })),
        }));
      },
    );

    app.get(
      "/plans/:id/series",
      {
        schema: {
          operationId: "getPlanSeries",
          summary: "Deposited and value by day, gain per month, projections",
          tags: ["plans"],
          params: Params,
          response: { 200: PlanSeriesSchema, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const plan = await readable(request.auth.id, request.params.id);
        if (!plan) return reply.code(404).send({ error: "plan_not_found" });
        const series = planSeries(await planInput(db, plan), today());
        return {
          days: [...series.days],
          gainPerMonth: [...series.gainPerMonth],
          projections: [...series.projections],
        };
      },
    );

    app.post(
      "/plans/:id/links",
      {
        schema: {
          operationId: "linkMovements",
          summary:
            "Link or unlink movements. Those that cannot be linked are left out with a reason; the rest change together, or none when the plan's units would go negative",
          tags: ["plans"],
          params: Params,
          body: z.object({
            movementIds: z.array(z.number().int().positive()).min(1).max(1000),
            linked: z.boolean(),
          }),
          response: {
            200: z
              .object({
                changed: z.number().int(),
                unchanged: z.number().int().describe("Already in the state asked"),
                refused: z.array(LinkRefusal),
              })
              .meta({ id: "LinkResult" }),
            401: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const { movementIds, linked } = request.body;
        const ids = [...new Set(movementIds)];
        const day = today();
        const out = await db.transaction().execute(async (trx) => {
          const row = await planRow(trx, ownerId, id);
          if (!row) return { status: 404 as const, body: { error: "plan_not_found" } };
          if (row.state !== "active")
            return { status: 409 as const, body: { error: "plan_closed" } };
          const movements = await owned(trx, ownerId)
            .movements()
            .select([
              "movements.id",
              "movements.portfolio_id",
              "movements.asset_id",
              "movements.type",
            ])
            .where("movements.id", "in", ids)
            .execute();
          // Someone else's movement refuses the whole request, as the other bulk actions do.
          if (movements.length !== ids.length) {
            return { status: 404 as const, body: { error: "movement_not_found" } };
          }
          await recordEndedMonths(trx, row, day);
          const plan = await loadPlan(trx, row);
          const assets = new Set(plan.securities.map((x) => x.assetId));
          const current = await linkedIds(trx, row.id);
          const next = new Set(current);
          const refused: z.infer<typeof LinkRefusal>[] = [];
          let unchanged = 0;
          const touched = new Set<number>();
          for (const m of movements) {
            if (linked) {
              const code =
                m.portfolio_id !== row.portfolioId
                  ? "other_portfolio"
                  : m.type !== "buy" && m.type !== "sell"
                    ? "not_a_trade"
                    : m.asset_id === null || !assets.has(m.asset_id)
                      ? "not_in_plan"
                      : null;
              if (code) {
                refused.push({ movementId: m.id, code });
                continue;
              }
            }
            if (current.has(m.id) === linked) {
              unchanged++;
              continue;
            }
            if (linked) next.add(m.id);
            else next.delete(m.id);
            if (m.asset_id !== null) touched.add(m.asset_id);
          }
          const problem = await negativeIn(trx, row.portfolioId, [...touched], next);
          if (problem) {
            return {
              status: 409 as const,
              body: { error: "plan_units_negative", details: { planId: row.id, ...problem } },
            };
          }
          const add = [...next].filter((m) => !current.has(m));
          const remove = [...current].filter((m) => !next.has(m));
          for (const movementId of add) {
            await trx
              .insertInto("plan_links")
              .values({
                owner_id: ownerId,
                plan_id: row.id,
                portfolio_id: row.portfolioId,
                movement_id: movementId,
              })
              .execute();
          }
          if (remove.length > 0) {
            await trx
              .deleteFrom("plan_links")
              .where("plan_id", "=", row.id)
              .where("movement_id", "in", remove)
              .execute();
          }
          return {
            status: 200 as const,
            result: { changed: add.length + remove.length, unchanged, refused },
          };
        });
        if (!("result" in out)) return reply.code(out.status).send(out.body);
        return out.result;
      },
    );
  };
}
