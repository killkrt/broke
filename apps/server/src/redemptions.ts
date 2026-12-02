import { type AssetMovement, computePosition, dec, toDecimalString } from "@broke/domain";
import type { Kysely } from "kysely";
import type { Database } from "./db/schema.ts";
import { movementsOf, quantityProblem } from "./positions.ts";
import { romeDate } from "./prices/time.ts";

/**
 * Bond redemption at maturity (domain.md, `redemption`). On the maturity date the server records a
 * redemption at 100 for the whole nominal held in each portfolio, marked as generated. While
 * unedited it follows the nominal held on that date and the asset's maturity (removed when nothing
 * is held, or when the bond is no longer matured). Editing, moving or deleting it is remembered in
 * redemption_dismissals: the edited one is the user's, and none is created again. It is never
 * written when the rest of the history contradicts it.
 */
export async function syncRedemption(
  db: Kysely<Database>,
  portfolioId: number,
  assetId: number,
  today: string = romeDate(new Date()),
): Promise<void> {
  const asset = await db
    .selectFrom("assets")
    .select(["type", "maturity_date", "quote_currency"])
    .where("id", "=", assetId)
    .executeTakeFirst();
  const generated = (
    await db
      .selectFrom("movements")
      .select("id")
      .where("portfolio_id", "=", portfolioId)
      .where("asset_id", "=", assetId)
      .where("type", "=", "redemption")
      .where("generated", "=", 1)
      .execute()
  ).map((r) => r.id);
  const removeGenerated = async () => {
    if (generated.length > 0) {
      await db.deleteFrom("movements").where("id", "in", generated).execute();
    }
  };
  // Not (or no longer) a matured bond: a maturity moved forward or a retyped asset.
  if (asset?.type !== "bond" || !asset.maturity_date || asset.maturity_date > today) {
    return removeGenerated();
  }
  const maturity = asset.maturity_date;
  const dismissed = await db
    .selectFrom("redemption_dismissals")
    .select("asset_id")
    .where("portfolio_id", "=", portfolioId)
    .where("asset_id", "=", assetId)
    .executeTakeFirst();
  if (dismissed) return removeGenerated();

  // Nominal held at the end of the maturity date, after the user's own movements (partial early
  // redemptions included) and before any generated redemption.
  const others = (await movementsOf(db, portfolioId, assetId)).filter(
    (m) => !generated.includes(Number(m.id)),
  );
  let nominal = dec("0");
  try {
    nominal = dec(
      computePosition(
        "bond",
        others.filter((m) => m.date <= maturity),
      ).state.quantity,
    );
  } catch {
    // An invalid history is reported by the movement checks; nothing to redeem from it.
  }
  if (nominal.isZero()) return removeGenerated();

  const fxRate = await rateOn(db, asset.quote_currency, maturity);
  if (fxRate === null) return; // Retried by the hourly run once the ECB rate is known.
  const values = {
    quantity: toDecimalString(nominal),
    price: "100",
    fees: "0",
    currency: asset.quote_currency,
    fx_rate: fxRate,
    date: maturity,
  };
  // Never write a redemption the rest of the history contradicts (e.g. the payout already
  // recorded as a sell after maturity): the user's own movements win.
  const candidate: AssetMovement = {
    id: -1,
    type: "redemption",
    date: maturity,
    quantity: values.quantity,
    price: "100",
    fees: "0",
    fxRate,
    sequence: Number.MAX_SAFE_INTEGER,
  };
  if (quantityProblem("bond", [...others, candidate])) return removeGenerated();

  const now = new Date().toISOString();
  const [keep, ...extra] = generated;
  if (keep === undefined) {
    await db
      .insertInto("movements")
      .values({
        ...values,
        portfolio_id: portfolioId,
        asset_id: assetId,
        type: "redemption",
        generated: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
  } else {
    const current = await db
      .selectFrom("movements")
      .select(["quantity", "fx_rate", "date", "currency"])
      .where("id", "=", keep)
      .executeTakeFirstOrThrow();
    if (
      current.quantity !== values.quantity ||
      current.fx_rate !== values.fx_rate ||
      current.date !== values.date ||
      current.currency !== values.currency
    ) {
      await db
        .updateTable("movements")
        .set({ ...values, updated_at: now })
        .where("id", "=", keep)
        .execute();
    }
  }
  if (extra.length > 0) await db.deleteFrom("movements").where("id", "in", extra).execute();
}

/** Every (portfolio, asset) pair that holds this asset: after the asset itself changed. */
export async function syncAssetRedemptions(db: Kysely<Database>, assetId: number): Promise<void> {
  const pairs = await db
    .selectFrom("movements")
    .select("portfolio_id")
    .where("asset_id", "=", assetId)
    .distinct()
    .execute();
  for (const p of pairs) await syncRedemption(db, p.portfolio_id, assetId);
}

async function rateOn(db: Kysely<Database>, currency: string, date: string) {
  if (currency === "EUR") return "1";
  const row = await db
    .selectFrom("fx_rates")
    .select("rate")
    .where("currency", "=", currency)
    .where("date", "<=", date)
    .orderBy("date", "desc")
    .limit(1)
    .executeTakeFirst();
  return row?.rate ?? null;
}

/** Every (portfolio, matured bond) pair with movements; run at startup and daily. */
export async function syncAllRedemptions(
  db: Kysely<Database>,
  today: string = romeDate(new Date()),
): Promise<void> {
  const pairs = await db
    .selectFrom("movements")
    .innerJoin("assets", "assets.id", "movements.asset_id")
    .select(["movements.portfolio_id", "movements.asset_id"])
    .where((eb) =>
      eb.or([
        eb.and([eb("assets.type", "=", "bond"), eb("assets.maturity_date", "<=", today)]),
        eb("movements.generated", "=", 1),
      ]),
    )
    .distinct()
    .execute();
  for (const p of pairs) {
    await db
      .transaction()
      .execute((trx) => syncRedemption(trx, p.portfolio_id, p.asset_id as number, today));
  }
}
