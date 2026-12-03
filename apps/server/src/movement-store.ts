import { dec, isDecimalString } from "@broke/domain";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import type { AssetType, Database, MovementType } from "./db/schema.ts";
import { recordPortfolios, unitsProblem } from "./plans.ts";
import { movementsOf, type QuantityProblem, quantityProblem } from "./positions.ts";
import { romeDate } from "./prices/time.ts";
import { syncRedemption } from "./redemptions.ts";
import { CalendarDate, Decimal } from "./routes/common.ts";

/** The rules of a movement, shared by the form's routes and the CSV import. */

// Refinements run even when the pattern failed, so they check the format again before parsing.
const PositiveDecimal = Decimal.refine(
  (v) => isDecimalString(v) && dec(v).greaterThan(0),
  "must be > 0",
);
const NonNegativeDecimal = Decimal.refine(
  (v) => isDecimalString(v) && !dec(v).isNegative(),
  "must be >= 0",
);
const NonZeroDecimal = Decimal.refine(
  (v) => isDecimalString(v) && !dec(v).isZero(),
  "must not be 0",
);
export const Label = z.string().trim().max(60);
export const Currency = z.string().regex(/^[A-Z]{3}$/);
export const AssetTypeEnum = z.enum(["stock", "etf", "etc_etn", "bond", "crypto"]);
export const TaxKindEnum = z.enum(["capital_gain", "withholding", "stamp_duty", "other"]);
export const MovementTypeEnum = z.enum([
  "buy",
  "sell",
  "redemption",
  "dividend",
  "coupon",
  "split",
  "tax",
]);

const common = {
  portfolioId: z.number().int().positive(),
  date: CalendarDate,
  broker: Label.nullable().default(null),
  note: z.string().trim().max(500).nullable().default(null),
};

const TradeBody = z
  .object({
    ...common,
    type: z.enum(["buy", "sell", "redemption"]),
    assetId: z.number().int().positive(),
    quantity: PositiveDecimal,
    price: NonNegativeDecimal,
    fees: NonNegativeDecimal,
    currency: Currency,
    fxRate: PositiveDecimal,
    accruedInterest: NonNegativeDecimal.nullable().default(null),
  })
  .meta({ id: "TradeBody" });

const IncomeBody = z
  .object({
    ...common,
    type: z.enum(["dividend", "coupon"]),
    assetId: z.number().int().positive(),
    grossAmount: PositiveDecimal,
    taxWithheld: NonNegativeDecimal,
    currency: Currency,
    fxRate: PositiveDecimal,
  })
  .meta({ id: "IncomeBody" });

const SplitBody = z
  .object({
    ...common,
    type: z.literal("split"),
    assetId: z.number().int().positive(),
    splitNew: PositiveDecimal,
    splitOld: PositiveDecimal,
  })
  .meta({ id: "SplitBody" });

const TaxBody = z
  .object({
    ...common,
    type: z.literal("tax"),
    assetId: z.number().int().positive().nullable().default(null),
    taxKind: TaxKindEnum,
    amount: NonZeroDecimal.describe("EUR; negative for a tax credit"),
  })
  .meta({ id: "TaxBody" });

export const MovementBody = z
  .discriminatedUnion("type", [TradeBody, IncomeBody, SplitBody, TaxBody])
  .meta({ id: "MovementBody" });

export type MovementInput = z.infer<typeof MovementBody>;

export function conflict(problem: QuantityProblem): ConflictBody {
  return { error: problem.code, details: { date: problem.date, held: problem.held } };
}

export interface ConflictBody {
  readonly error: string;
  readonly details: Record<string, string | number>;
}

export type Group = { portfolioId: number; assetId: number };

/** The position a movement belongs to; a tax movement belongs to none. */
export function groupOfBody(b: MovementInput): Group[] {
  return b.type === "tax" || b.assetId === null
    ? []
    : [{ portfolioId: b.portfolioId, assetId: b.assetId }];
}

export function movementStore(db: Db, now: () => Date = () => new Date()) {
  const today = () => romeDate(now());

  const fail = (status: 400 | 404, body: { error: string }) => ({
    ok: false as const,
    status,
    body,
  });

  /** Checks ownership and the field rules of each type. */
  async function validate(ownerId: number, b: MovementInput) {
    const o = owned(db, ownerId);
    if (!(await o.ownsPortfolio(b.portfolioId))) return fail(404, { error: "portfolio_not_found" });
    let assetType: AssetType | null = null;
    if (b.assetId !== null) {
      const asset = await o
        .assets()
        .select(["assets.type"])
        .where("assets.id", "=", b.assetId)
        .executeTakeFirst();
      if (!asset) return fail(404, { error: "asset_not_found" });
      assetType = asset.type;
    }
    if ("currency" in b && b.currency === "EUR" && !dec(b.fxRate).equals(1)) {
      return fail(400, { error: "eur_rate_must_be_one" });
    }
    const bond = assetType === "bond";
    switch (b.type) {
      case "buy":
      case "sell":
        if (b.accruedInterest !== null && !bond)
          return fail(400, { error: "accrued_only_for_bonds" });
        break;
      case "redemption":
        if (!bond) return fail(400, { error: "redemption_only_for_bonds" });
        break;
      case "dividend":
        if (bond) return fail(400, { error: "dividend_not_for_bonds" });
        break;
      case "coupon":
        if (!bond) return fail(400, { error: "coupon_only_for_bonds" });
        break;
      case "split":
        if (bond) return fail(400, { error: "split_not_for_bonds" });
        if (dec(b.splitNew).equals(dec(b.splitOld))) return fail(400, { error: "split_ratio_one" });
        break;
      case "tax":
        break;
    }
    if (
      (b.type === "dividend" || b.type === "coupon") &&
      dec(b.taxWithheld).greaterThan(dec(b.grossAmount))
    ) {
      return fail(400, { error: "withheld_exceeds_gross" });
    }
    // Movement dates are Italian calendar dates: compare with today in Rome, not in UTC.
    if (b.date > today()) {
      return fail(400, { error: "date_in_future" });
    }
    return { ok: true as const };
  }

  const NONE = {
    quantity: null,
    price: null,
    fees: null,
    accrued_interest: null,
    gross_amount: null,
    tax_withheld: null,
    split_new: null,
    split_old: null,
    tax_kind: null,
    amount: null,
  };

  async function values(b: MovementInput) {
    const base = {
      ...NONE,
      portfolio_id: b.portfolioId,
      asset_id: b.assetId,
      type: b.type as MovementType,
      date: b.date,
      broker: b.broker || null,
      note: b.note || null,
    };
    switch (b.type) {
      case "buy":
      case "sell":
      case "redemption":
        return {
          ...base,
          currency: b.currency,
          fx_rate: b.fxRate,
          quantity: b.quantity,
          price: b.price,
          fees: b.fees,
          accrued_interest: b.accruedInterest,
        };
      case "dividend":
      case "coupon":
        return {
          ...base,
          currency: b.currency,
          fx_rate: b.fxRate,
          gross_amount: b.grossAmount,
          tax_withheld: b.taxWithheld,
        };
      case "split": {
        const a = await db
          .selectFrom("assets")
          .select("quote_currency")
          .where("id", "=", b.assetId)
          .executeTakeFirstOrThrow();
        return {
          ...base,
          currency: a.quote_currency,
          fx_rate: "1",
          split_new: b.splitNew,
          split_old: b.splitOld,
        };
      }
      case "tax":
        return { ...base, currency: "EUR", fx_rate: "1", tax_kind: b.taxKind, amount: b.amount };
    }
  }

  async function assetTypeOf(trx: Kysely<Database>, assetId: number) {
    const r = await trx
      .selectFrom("assets")
      .select("type")
      .where("id", "=", assetId)
      .executeTakeFirstOrThrow();
    return r.type;
  }

  /** After a change inside `trx`, every touched position must stay valid at every date. */
  async function check(trx: Kysely<Database>, groups: readonly Group[]) {
    for (const g of groups) {
      const problem = quantityProblem(
        await assetTypeOf(trx, g.assetId),
        await movementsOf(trx, g.portfolioId, g.assetId),
      );
      if (problem) return problem;
    }
    return null;
  }

  /** The position a stored movement belongs to, read inside the transaction that changes it. */
  async function groupsOf(trx: Kysely<Database>, ids: readonly number[]): Promise<Group[]> {
    if (ids.length === 0) return [];
    const rows = await trx
      .selectFrom("movements")
      .select(["portfolio_id", "asset_id", "type"])
      .where("id", "in", ids)
      .execute();
    return rows
      .filter((r) => r.asset_id !== null && r.type !== "tax")
      .map((r) => ({ portfolioId: r.portfolio_id, assetId: r.asset_id as number }));
  }

  /** Editing, moving or deleting a generated redemption: remember it, so it is not created again. */
  async function dismissGenerated(trx: Kysely<Database>, ids: readonly number[]) {
    const rows = await trx
      .selectFrom("movements")
      .select(["portfolio_id", "asset_id"])
      .where("id", "in", ids)
      .where("type", "=", "redemption")
      .where("generated", "=", 1)
      .execute();
    for (const r of rows) {
      await trx
        .insertInto("redemption_dismissals")
        .values({
          portfolio_id: r.portfolio_id,
          asset_id: r.asset_id as number,
          created_at: new Date().toISOString(),
        })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
  }

  class Rollback extends Error {
    readonly body: ConflictBody;
    constructor(body: ConflictBody) {
      super("rollback");
      this.body = body;
    }
  }

  /** The portfolios of stored movements, read inside the transaction that changes them. */
  async function portfoliosOf(trx: Kysely<Database>, ids: readonly number[]): Promise<number[]> {
    if (ids.length === 0) return [];
    const rows = await trx
      .selectFrom("movements")
      .select("portfolio_id")
      .where("id", "in", ids)
      .distinct()
      .execute();
    return rows.map((r) => r.portfolio_id);
  }

  /**
   * Runs `change` in a transaction and rolls it back if it breaks a quantity rule or makes a plan's
   * units negative. The ended months of the plans of `portfolios` (those the change writes in) are
   * recorded first (D36).
   */
  async function guarded<T>(
    portfolios: (trx: Kysely<Database>) => Promise<readonly number[]>,
    change: (trx: Kysely<Database>) => Promise<{ result: T; groups: Group[] }>,
  ): Promise<{ result: T } | { conflict: ConflictBody }> {
    try {
      return await db.transaction().execute(async (trx) => {
        await recordPortfolios(trx, await portfolios(trx), today());
        const { result, groups } = await change(trx);
        // A generated redemption follows the nominal held at maturity (domain.md).
        for (const g of groups) await syncRedemption(trx, g.portfolioId, g.assetId);
        const problem = await check(trx, groups);
        if (problem) throw new Rollback(conflict(problem));
        const plan = await unitsProblem(trx, groups);
        if (plan) {
          throw new Rollback({
            error: "plan_units_negative",
            details: { planId: plan.planId, assetId: plan.assetId, date: plan.date },
          });
        }
        return { result };
      });
    } catch (error) {
      if (error instanceof Rollback) return { conflict: error.body };
      throw error;
    }
  }

  /**
   * Links a movement loses when it changes (domain.md "Changes that touch the links"): moved to
   * another portfolio, another asset, or no longer a buy or a sell.
   */
  async function dropLinks(
    trx: Kysely<Database>,
    id: number,
    next: { portfolioId: number; assetId: number | null; type: MovementType },
  ) {
    const old = await trx
      .selectFrom("movements")
      .select(["portfolio_id", "asset_id"])
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    if (
      old.portfolio_id !== next.portfolioId ||
      old.asset_id !== next.assetId ||
      (next.type !== "buy" && next.type !== "sell")
    ) {
      await trx.deleteFrom("plan_links").where("movement_id", "=", id).execute();
    }
  }

  return { validate, values, check, groupsOf, portfoliosOf, dismissGenerated, guarded, dropLinks };
}
