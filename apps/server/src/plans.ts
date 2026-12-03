import {
  dec,
  monthOf,
  monthsToRecord,
  negativeUnits,
  type PlanAsset,
  type PlanDefinition,
  type PlanInput,
  recordMonth,
  type SeriesPosition,
  toDecimalString,
} from "@broke/domain";
import type { Kysely, Selectable } from "kysely";
import type { Database, PlanState, PlansTable } from "./db/schema.ts";
import { toMovements } from "./positions.ts";
import { assetPricing, ownerMovements, positionGroups, seriesPosition } from "./valuation.ts";

/**
 * Savings plans on the server (domain.md "Savings plan (PAC)", D36): reading a plan and building the
 * engine's input, recording ended months, and the check on the plan's units. Every function takes
 * the connection it runs on, so it can run inside the transaction of a change.
 */

type Conn = Kysely<Database>;

export interface PlanRow {
  readonly id: number;
  readonly ownerId: number;
  readonly portfolioId: number;
  readonly state: PlanState;
  readonly target: string;
  readonly targetDate: string;
  readonly budget: string | null;
  readonly createdOn: string;
  readonly closedOn: string | null;
  readonly recordedThrough: string | null;
}

export interface ClassRow {
  readonly id: number;
  readonly name: string;
  readonly weight: string;
  readonly retired: boolean;
  readonly position: number;
}

export interface SecurityRow {
  readonly id: number;
  readonly classId: number;
  readonly assetId: number;
  readonly share: string;
  readonly fractional: boolean;
  readonly retired: boolean;
  readonly position: number;
}

export interface LoadedPlan {
  readonly row: PlanRow;
  /** In the plan's order. */
  readonly classes: readonly ClassRow[];
  /** In the plan's order: by class, then by position. */
  readonly securities: readonly SecurityRow[];
}

/** The plan, only when it is the owner's (guardrail 6). */
export async function planRow(db: Conn, ownerId: number, id: number): Promise<PlanRow | null> {
  const r = await db
    .selectFrom("plans")
    .selectAll()
    .where("id", "=", id)
    .where("owner_id", "=", ownerId)
    .executeTakeFirst();
  return r ? toPlanRow(r) : null;
}

/** The active plan of the owner's portfolio, if any. */
export async function activePlanRow(
  db: Conn,
  ownerId: number,
  portfolioId: number,
): Promise<PlanRow | null> {
  const r = await db
    .selectFrom("plans")
    .selectAll()
    .where("owner_id", "=", ownerId)
    .where("portfolio_id", "=", portfolioId)
    .where("state", "=", "active")
    .executeTakeFirst();
  return r ? toPlanRow(r) : null;
}

function toPlanRow(r: Selectable<PlansTable>): PlanRow {
  return {
    id: r.id,
    ownerId: r.owner_id,
    portfolioId: r.portfolio_id,
    state: r.state,
    target: r.target,
    targetDate: r.target_date,
    budget: r.budget,
    createdOn: r.created_on,
    closedOn: r.closed_on,
    recordedThrough: r.recorded_through,
  };
}

export async function loadPlan(db: Conn, row: PlanRow): Promise<LoadedPlan> {
  const classes = (
    await db
      .selectFrom("plan_classes")
      .selectAll()
      .where("plan_id", "=", row.id)
      .where("owner_id", "=", row.ownerId)
      .orderBy("position")
      .orderBy("id")
      .execute()
  ).map((c) => ({
    id: c.id,
    name: c.name,
    weight: c.weight,
    retired: c.retired === 1,
    position: c.position,
  }));
  const order = new Map(classes.map((c, i) => [c.id, i]));
  const securities = (
    await db
      .selectFrom("plan_securities")
      .selectAll()
      .where("plan_id", "=", row.id)
      .where("owner_id", "=", row.ownerId)
      .execute()
  )
    .map((x) => ({
      id: x.id,
      classId: x.class_id,
      assetId: x.asset_id,
      share: x.share,
      fractional: x.fractional === 1,
      retired: x.retired === 1,
      position: x.position,
    }))
    .sort(
      (a, b) =>
        (order.get(a.classId) ?? 0) - (order.get(b.classId) ?? 0) ||
        a.position - b.position ||
        a.id - b.id,
    );
  return { row, classes, securities };
}

export function definition(plan: LoadedPlan): PlanDefinition {
  return {
    target: plan.row.target,
    targetDate: plan.row.targetDate,
    budget: plan.row.budget,
    createdOn: plan.row.createdOn,
    closedOn: plan.row.closedOn,
    classes: plan.classes.map((c) => ({
      id: c.id,
      name: c.name,
      weight: c.weight,
      retired: c.retired,
    })),
    securities: plan.securities.map((x) => ({
      id: x.id,
      classId: x.classId,
      assetId: x.assetId,
      share: x.share,
      fractional: x.fractional,
      retired: x.retired,
    })),
  };
}

export async function linkedIds(db: Conn, planId: number): Promise<Set<number>> {
  const rows = await db
    .selectFrom("plan_links")
    .select("movement_id")
    .where("plan_id", "=", planId)
    .execute();
  return new Set(rows.map((r) => r.movement_id));
}

/**
 * The engine's input: each plan asset as the plan's portfolio has it (every movement of it there,
 * with the prices of the valuation series), so a security's unit price is the portfolio's own (D36).
 * An asset the portfolio has never traded gets its own prices and rates, without trade prices.
 */
export async function planInput(
  db: Conn,
  plan: LoadedPlan,
  linked?: ReadonlySet<number>,
): Promise<PlanInput> {
  const { row } = plan;
  const ids = [...new Set(plan.securities.map((x) => x.assetId))];
  const everything = await ownerMovements(db, row.ownerId);
  const pricing = await assetPricing(db, row.ownerId, ids, everything, "all");
  const groups = positionGroups(
    everything.filter((m) => m.portfolio_id === row.portfolioId),
    pricing,
  );
  const assets: PlanAsset[] = [];
  for (const assetId of ids) {
    const group = groups.find((g) => g.asset.id === assetId);
    if (group) {
      assets.push({ assetId, position: seriesPosition(group, everything) });
      continue;
    }
    const a = pricing.get(assetId);
    if (!a) continue;
    const position: SeriesPosition = {
      type: a.type,
      movements: [],
      otherSplits: toMovements(
        everything.filter((m) => m.type === "split" && m.asset_id === assetId),
      ).filter((m) => m.type === "split"),
      ...a.inputs,
      tradePrices: [],
    };
    assets.push({ assetId, position });
  }
  return {
    plan: definition(plan),
    assets,
    linked: linked ?? (await linkedIds(db, row.id)),
  };
}

/**
 * Records the asked figures of every month of the plan that has ended and is not recorded yet
 * (domain.md "Month by month", D36), with the plan as it is now: call before any change.
 */
export async function recordEndedMonths(db: Conn, row: PlanRow, today: string): Promise<void> {
  if (row.state !== "active") return;
  const plan = await loadPlan(db, row);
  const months = monthsToRecord(definition(plan), row.recordedThrough, today);
  const last = months.at(-1);
  if (last === undefined) return;
  const input = await planInput(db, plan);
  for (const month of months) await writeRecord(db, row, recordMonth(input, month));
  await db.updateTable("plans").set({ recorded_through: last }).where("id", "=", row.id).execute();
}

/** Records the ended months of the active plans of these portfolios (before a movement write). */
export async function recordPortfolios(
  db: Conn,
  portfolioIds: readonly number[],
  today: string,
): Promise<void> {
  const ids = [...new Set(portfolioIds)];
  if (ids.length === 0) return;
  const rows = await db
    .selectFrom("plans")
    .selectAll()
    .where("portfolio_id", "in", ids)
    .where("state", "=", "active")
    .execute();
  for (const r of rows) await recordEndedMonths(db, toPlanRow(r), today);
}

async function writeRecord(
  db: Conn,
  row: PlanRow,
  rows: ReturnType<typeof recordMonth>,
): Promise<void> {
  for (const r of rows) {
    await db
      .insertInto("plan_months")
      .values({
        owner_id: row.ownerId,
        plan_id: row.id,
        month: r.month,
        asset_id: Number(r.assetId),
        class_id: r.classId === null ? null : Number(r.classId),
        class_name: r.className,
        asked_units: r.askedUnits,
        price: r.price,
        asked_amount: r.askedAmount,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
  }
}

/**
 * Closes the plan on `today`: ended months first, then the closing month as at the closing date
 * (domain.md "End").
 */
export async function closePlan(db: Conn, row: PlanRow, today: string): Promise<void> {
  await recordEndedMonths(db, row, today);
  const closed: PlanRow = { ...row, state: "closed", closedOn: today };
  const plan = await loadPlan(db, closed);
  const input = await planInput(db, plan);
  const month = monthOf(today);
  await writeRecord(db, closed, recordMonth(input, month));
  await db
    .updateTable("plans")
    .set({
      state: "closed",
      closed_on: today,
      recorded_through: month,
      updated_at: new Date().toISOString(),
    })
    .where("id", "=", row.id)
    .execute();
}

export interface UnitsProblem {
  readonly planId: number;
  readonly assetId: number;
  readonly date: string;
}

/**
 * The first plan whose units would go below 0 (domain.md "Changes that touch the links"), among the
 * plans of these portfolios holding these assets, active or closed; `linked` overrides the links of
 * one plan (a link change not yet written).
 */
export async function unitsProblem(
  db: Conn,
  groups: readonly { portfolioId: number; assetId: number }[],
  override?: { planId: number; linked: ReadonlySet<number> },
): Promise<UnitsProblem | null> {
  if (groups.length === 0) return null;
  const portfolios = [...new Set(groups.map((g) => g.portfolioId))];
  const rows = await db
    .selectFrom("plan_securities")
    .innerJoin("plans", "plans.id", "plan_securities.plan_id")
    .select(["plans.id as planId", "plans.portfolio_id as portfolioId", "plan_securities.asset_id"])
    .where("plans.portfolio_id", "in", portfolios)
    .execute();
  const wanted = new Set(groups.map((g) => `${g.portfolioId}:${g.assetId}`));
  const byPlan = new Map<number, { portfolioId: number; assets: Set<number> }>();
  for (const r of rows) {
    if (!wanted.has(`${r.portfolioId}:${r.asset_id}`)) continue;
    const p = byPlan.get(r.planId) ?? { portfolioId: r.portfolioId, assets: new Set<number>() };
    p.assets.add(r.asset_id);
    byPlan.set(r.planId, p);
  }
  for (const [planId, p] of byPlan) {
    const linked =
      override?.planId === planId ? override.linked : await linkedIds(db, Number(planId));
    const problem = await negativeIn(db, p.portfolioId, [...p.assets], linked);
    if (problem) return { planId, ...problem };
  }
  return null;
}

/** The engine's check on the plan's units of these assets of one portfolio. */
export async function negativeIn(
  db: Conn,
  portfolioId: number,
  assetIds: readonly number[],
  linked: ReadonlySet<number>,
): Promise<{ assetId: number; date: string } | null> {
  if (assetIds.length === 0) return null;
  const rows = await db
    .selectFrom("movements")
    .innerJoin("assets", "assets.id", "movements.asset_id")
    .select([
      "assets.type as assetType",
      "movements.asset_id",
      "movements.id",
      "movements.type",
      "movements.date",
      "movements.quantity",
      "movements.price",
      "movements.fees",
      "movements.fx_rate",
      "movements.accrued_interest",
      "movements.gross_amount",
      "movements.tax_withheld",
      "movements.split_new",
      "movements.split_old",
      "movements.tax_kind",
      "movements.amount",
    ])
    .where("movements.portfolio_id", "=", portfolioId)
    .where("movements.asset_id", "in", assetIds)
    .execute();
  const assets: PlanAsset[] = assetIds.map((assetId) => {
    const own = rows.filter((r) => r.asset_id === assetId);
    return {
      assetId,
      position: {
        type: own[0]?.assetType ?? "etf",
        movements: toMovements(own),
        prices: [],
        restatable: false,
        tradePrices: [],
        rates: null,
        tradeRates: [],
      },
    };
  });
  const found = negativeUnits(assets, linked);
  return found ? { assetId: Number(found.assetId), date: found.date } : null;
}

/** Ids of the plans each movement is linked to. */
export async function planIdsOf(
  db: Conn,
  ownerId: number,
  movementIds?: readonly number[],
): Promise<Map<number, number[]>> {
  let q = db
    .selectFrom("plan_links")
    .select(["movement_id", "plan_id"])
    .where("owner_id", "=", ownerId);
  if (movementIds) {
    if (movementIds.length === 0) return new Map();
    q = q.where("movement_id", "in", movementIds);
  }
  const out = new Map<number, number[]>();
  for (const r of await q.orderBy("plan_id").execute()) {
    const list = out.get(r.movement_id) ?? [];
    list.push(r.plan_id);
    out.set(r.movement_id, list);
  }
  return out;
}

/** Percent sums of a plan, exact. */
export const sum = (values: readonly string[]) =>
  toDecimalString(values.reduce((acc, v) => acc.plus(dec(v)), dec("0")));
