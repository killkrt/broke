import { dec, toDecimalString } from "@broke/domain";
import type { Kysely } from "kysely";
import { owned } from "./db/owned.ts";
import type { Database } from "./db/schema.ts";
import type { ClassRow, LoadedPlan, PlanRow, SecurityRow } from "./plans.ts";

/**
 * Saving a plan's definition (domain.md "Savings plan (PAC)": entities, "Removing a security or a
 * class"). The request carries the whole definition; classes and securities keep their ids, so
 * links survive a move between classes. An existing security left out, or sent without a share, is
 * retired when it has linked movements and removed otherwise; a class follows its securities.
 */

type Conn = Kysely<Database>;

export interface SecurityInput {
  readonly id?: number | null | undefined;
  readonly assetId: number;
  /** Percent of the class; null: retired (allowed only for a security with links or retired). */
  readonly share: string | null;
  readonly fractional: boolean;
}

export interface ClassInput {
  readonly id?: number | null | undefined;
  readonly name: string;
  /** Percent of the plan; null: retired, or removed when none of its securities stays retired. */
  readonly weight: string | null;
  readonly securities: readonly SecurityInput[];
}

export interface DefinitionInput {
  readonly target: string;
  readonly targetDate: string;
  readonly budget: string | null;
  readonly classes: readonly ClassInput[];
}

export interface DefinitionOutcome {
  /** Securities and classes retired by this change (not those already retired). */
  readonly retired: {
    readonly securities: readonly { readonly id: number; readonly assetId: number }[];
    readonly classes: readonly { readonly id: number; readonly name: string }[];
  };
  /** Removed outright, with their month record. */
  readonly removed: {
    readonly securities: readonly { readonly id: number; readonly assetId: number }[];
    readonly classes: readonly { readonly id: number; readonly name: string }[];
  };
}

export interface DefinitionError {
  readonly status: 400 | 404;
  readonly error: string;
  readonly details?: Record<string, string | number>;
}

interface PlannedSecurity {
  readonly id: number | null;
  readonly assetId: number;
  readonly share: string;
  readonly fractional: boolean;
  readonly retired: boolean;
}

interface PlannedClass {
  readonly id: number | null;
  readonly name: string;
  readonly weight: string;
  readonly retired: boolean;
  readonly securities: PlannedSecurity[];
}

const HUNDRED = dec("100");
const canonical = (v: string) => toDecimalString(dec(v));

/** Ids of the plan's securities that have at least one linked movement. */
export async function securitiesWithLinks(db: Conn, plan: LoadedPlan): Promise<Set<number>> {
  const rows = await db
    .selectFrom("plan_links")
    .innerJoin("movements", "movements.id", "plan_links.movement_id")
    .select("movements.asset_id")
    .where("plan_links.plan_id", "=", plan.row.id)
    .distinct()
    .execute();
  const assets = new Set(rows.map((r) => r.asset_id));
  return new Set(plan.securities.filter((x) => assets.has(x.assetId)).map((x) => x.id));
}

/**
 * Checks `input` against the plan as it is (`plan` null for a new one) and works out what it
 * becomes. Writes nothing.
 */
export async function planDefinition(
  db: Conn,
  ownerId: number,
  plan: LoadedPlan | null,
  input: DefinitionInput,
  today: string,
): Promise<{ classes: PlannedClass[]; outcome: DefinitionOutcome } | DefinitionError> {
  const bad = (error: string, details?: Record<string, string | number>): DefinitionError => ({
    status: 400,
    error,
    ...(details ? { details } : {}),
  });
  if (input.targetDate < today && input.targetDate !== plan?.row.targetDate) {
    return bad("plan_target_date_past");
  }
  const classesById = new Map<number, ClassRow>(plan?.classes.map((c) => [c.id, c]) ?? []);
  const securitiesById = new Map<number, SecurityRow>(plan?.securities.map((x) => [x.id, x]) ?? []);
  const withLinks = plan ? await securitiesWithLinks(db, plan) : new Set<number>();

  // Ids named by the request, and the securities it adds again by their asset (they keep their id).
  const namedClasses = new Set<number>();
  const namedSecurities = new Set<number>();
  for (const [i, c] of input.classes.entries()) {
    if (c.id != null) {
      if (!classesById.has(c.id) || namedClasses.has(c.id)) {
        return bad("plan_unknown_class", { class: i });
      }
      namedClasses.add(c.id);
    }
    for (const [j, x] of c.securities.entries()) {
      if (x.id == null) continue;
      const existing = securitiesById.get(x.id);
      if (!existing || namedSecurities.has(x.id)) {
        return bad("plan_unknown_security", { class: i, security: j });
      }
      if (existing.assetId !== x.assetId) {
        return bad("plan_security_asset_changed", { class: i, security: j });
      }
      namedSecurities.add(x.id);
    }
  }
  const byAsset = new Map(plan?.securities.map((x) => [x.assetId, x]) ?? []);
  const seenAssets = new Set<number>();
  const usable = new Map(
    (
      await owned(db, ownerId)
        .assets()
        .select(["assets.id", "assets.type"])
        .where(
          "assets.id",
          "in",
          input.classes.flatMap((c) => c.securities.map((x) => x.assetId)).concat(0),
        )
        .execute()
    ).map((a) => [a.id, a.type]),
  );

  const classes: PlannedClass[] = [];
  for (const [i, c] of input.classes.entries()) {
    const securities: PlannedSecurity[] = [];
    for (const [j, x] of c.securities.entries()) {
      const at = { class: i, security: j };
      if (seenAssets.has(x.assetId)) return bad("plan_duplicate_security", at);
      seenAssets.add(x.assetId);
      const type = usable.get(x.assetId);
      if (type === undefined) return { status: 404, error: "asset_not_found", details: at };
      if (type === "bond") return bad("plan_bond_not_allowed", at);
      let id = x.id ?? null;
      if (id === null) {
        // The same asset again: it is that security, retired or left out, brought back.
        const again = byAsset.get(x.assetId);
        if (again && !namedSecurities.has(again.id)) {
          id = again.id;
          namedSecurities.add(id);
        }
      }
      const existing = id === null ? undefined : securitiesById.get(id);
      if (x.share === null) {
        if (!existing || !(existing.retired || withLinks.has(existing.id))) {
          return bad("plan_share_required", at);
        }
        securities.push({
          id,
          assetId: x.assetId,
          share: "0",
          fractional: x.fractional,
          retired: true,
        });
      } else {
        securities.push({
          id,
          assetId: x.assetId,
          share: canonical(x.share),
          fractional: x.fractional,
          retired: false,
        });
      }
    }
    classes.push({
      id: c.id ?? null,
      name: c.name,
      weight: c.weight === null ? "0" : canonical(c.weight),
      retired: c.weight === null,
      securities,
    });
  }

  // Existing securities left out: retired with links (in their class), removed otherwise.
  const removedSecurities: SecurityRow[] = [];
  const leftOutClasses = new Map<number, PlannedClass>();
  for (const x of plan?.securities ?? []) {
    if (namedSecurities.has(x.id)) continue;
    if (!withLinks.has(x.id)) {
      removedSecurities.push(x);
      continue;
    }
    const kept: PlannedSecurity = {
      id: x.id,
      assetId: x.assetId,
      share: "0",
      fractional: x.fractional,
      retired: true,
    };
    const inBody = classes.find((c) => c.id === x.classId);
    if (inBody) {
      inBody.securities.push(kept);
      continue;
    }
    const old = classesById.get(x.classId) as ClassRow;
    const c = leftOutClasses.get(old.id) ?? {
      id: old.id,
      name: old.name,
      weight: "0",
      retired: true,
      securities: [],
    };
    c.securities.push(kept);
    leftOutClasses.set(old.id, c);
  }

  for (const [i, c] of classes.entries()) {
    const active = c.securities.filter((x) => !x.retired);
    if (c.retired) {
      if (active.length > 0) return bad("plan_class_weight_required", { class: i });
      continue;
    }
    if (active.length === 0) return bad("plan_class_empty", { class: i });
    const total = active.reduce((acc, x) => acc.plus(dec(x.share)), dec("0"));
    if (!total.equals(HUNDRED)) {
      return bad("plan_shares_sum", { class: i, sum: toDecimalString(total) });
    }
  }
  const all = [...classes, ...leftOutClasses.values()];
  // A retired class with no security left goes.
  const kept = all.filter((c) => !c.retired || c.securities.length > 0);
  const active = kept.filter((c) => !c.retired);
  if (active.length === 0) return bad("plan_no_class");
  const total = active.reduce((acc, c) => acc.plus(dec(c.weight)), dec("0"));
  if (!total.equals(HUNDRED)) return bad("plan_weights_sum", { sum: toDecimalString(total) });

  const keptClassIds = new Set(kept.map((c) => c.id));
  return {
    classes: kept,
    outcome: {
      retired: {
        securities: kept
          .flatMap((c) => c.securities)
          .filter((x) => x.retired && x.id !== null && !securitiesById.get(x.id)?.retired)
          .map((x) => ({ id: x.id as number, assetId: x.assetId })),
        classes: kept
          .filter((c) => c.retired && c.id !== null && !classesById.get(c.id)?.retired)
          .map((c) => ({ id: c.id as number, name: c.name })),
      },
      removed: {
        securities: removedSecurities.map((x) => ({ id: x.id, assetId: x.assetId })),
        classes: (plan?.classes ?? [])
          .filter((c) => !keptClassIds.has(c.id))
          .map((c) => ({ id: c.id, name: c.name })),
      },
    },
  };
}

/** Writes a definition checked by planDefinition: the plan's fields, classes and securities. */
export async function writeDefinition(
  db: Conn,
  row: PlanRow,
  input: DefinitionInput,
  classes: readonly PlannedClass[],
  outcome: DefinitionOutcome,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .updateTable("plans")
    .set({
      target: canonical(input.target),
      target_date: input.targetDate,
      budget: input.budget === null ? null : canonical(input.budget),
      updated_at: now,
    })
    .where("id", "=", row.id)
    .execute();
  // Removed securities go first, with their record rows, so their asset can come back as new.
  const removed = outcome.removed.securities;
  if (removed.length > 0) {
    await db
      .deleteFrom("plan_securities")
      .where(
        "id",
        "in",
        removed.map((x) => x.id),
      )
      .execute();
    await db
      .deleteFrom("plan_months")
      .where("plan_id", "=", row.id)
      .where(
        "asset_id",
        "in",
        removed.map((x) => x.assetId),
      )
      .execute();
  }
  for (const [position, c] of classes.entries()) {
    let classId = c.id;
    const values = { name: c.name, weight: c.weight, retired: c.retired ? 1 : 0, position };
    if (classId === null) {
      classId = (
        await db
          .insertInto("plan_classes")
          .values({ ...values, owner_id: row.ownerId, plan_id: row.id })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
    } else {
      await db.updateTable("plan_classes").set(values).where("id", "=", classId).execute();
    }
    for (const [i, x] of c.securities.entries()) {
      const v = {
        class_id: classId,
        share: x.share,
        fractional: x.fractional ? 1 : 0,
        retired: x.retired ? 1 : 0,
        position: i,
      };
      if (x.id === null) {
        await db
          .insertInto("plan_securities")
          .values({ ...v, owner_id: row.ownerId, plan_id: row.id, asset_id: x.assetId })
          .execute();
      } else {
        await db.updateTable("plan_securities").set(v).where("id", "=", x.id).execute();
      }
    }
  }
  // Classes go last: a security moved out of a removed class has its new class by now.
  const gone = outcome.removed.classes.map((c) => c.id);
  if (gone.length > 0) await db.deleteFrom("plan_classes").where("id", "in", gone).execute();
}
