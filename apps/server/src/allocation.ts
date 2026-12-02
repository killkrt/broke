import { allocation, countryOfIsin, type Holding } from "@broke/domain";
import type { Db } from "./db/database.ts";
import { valuePositions } from "./overview.ts";
import { romeDate } from "./prices/time.ts";
import { ownerMovements } from "./valuation.ts";

/** Breakdown of the value of one portfolio or of all (domain.md "Allocation"). */
export async function allocationOf(db: Db, ownerId: number, portfolioId: number | null) {
  const everything = await ownerMovements(db, ownerId);
  const rows =
    portfolioId === null ? everything : everything.filter((r) => r.portfolio_id === portfolioId);
  const today = romeDate(new Date());
  const valued = (await valuePositions(db, ownerId, rows, everything, today)).filter(
    (v) => v.valuation.value !== "0",
  );
  const ids = [...new Set(valued.map((v) => v.asset.id))];
  const weights =
    ids.length === 0
      ? []
      : await db.selectFrom("asset_countries").selectAll().where("asset_id", "in", ids).execute();
  const isins =
    ids.length === 0
      ? []
      : await db.selectFrom("asset_isins").selectAll().where("asset_id", "in", ids).execute();

  const countriesOf = (id: number, type: string): Holding["countries"] => {
    const known = weights.filter((w) => w.asset_id === id);
    if (known.length > 0) return known;
    if (type !== "stock" && type !== "bond") return null;
    for (const i of isins) {
      const country = i.asset_id === id ? countryOfIsin(i.isin) : null;
      if (country) return [{ country, percent: "100" }];
    }
    return null;
  };

  const a = allocation(
    valued.map((v) => ({
      key: String(v.asset.id),
      type: v.asset.type,
      currency: v.asset.currency,
      value: v.valuation.value,
      countries: countriesOf(v.asset.id, v.asset.type),
    })),
  );
  const assetOf = new Map(valued.map((v) => [String(v.asset.id), v.asset]));
  return {
    total: a.total,
    byType: [...a.type],
    byCurrency: [...a.currency],
    bySecurity: a.security.map((s) => ({
      ...s,
      assetId: Number(s.key),
      name: assetOf.get(s.key)?.name ?? "",
      ticker: assetOf.get(s.key)?.ticker ?? null,
    })),
    byArea: a.area.map((g) => ({ ...g, countries: [...g.countries] })),
  };
}
