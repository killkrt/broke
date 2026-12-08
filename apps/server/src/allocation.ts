import {
  type AssetClass,
  allocation,
  classWeights,
  countryOfIsin,
  type Holding,
  type MixClass,
  percentSplit,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import type { AssetType } from "./db/schema.ts";
import { valuePositions } from "./overview.ts";
import { romeDate } from "./prices/time.ts";
import { ownerMovements } from "./valuation.ts";

/** Where a security's countries come from: a fund's published breakdown, or its company, issuer or ISIN. */
export type CountrySource = "published" | "derived";

export interface AssetProfile {
  readonly countries: Holding["countries"];
  readonly countrySource: CountrySource | null;
  readonly mix: readonly { readonly class: MixClass; readonly percent: string }[];
  readonly choice: AssetClass | null;
  readonly classes: Holding["classes"];
}

/**
 * What the allocation knows of each security for this owner: countries (with the ISIN fallback),
 * published mix and the owner's choice of class (domain.md "Allocation").
 */
export async function assetProfiles(
  db: Db,
  ownerId: number,
  assets: readonly { readonly id: number; readonly type: AssetType }[],
): Promise<Map<number, AssetProfile>> {
  const ids = [...new Set(assets.map((a) => a.id))];
  const out = new Map<number, AssetProfile>();
  if (ids.length === 0) return out;
  const [weights, isins, mixes, choices] = await Promise.all([
    db.selectFrom("asset_countries").selectAll().where("asset_id", "in", ids).execute(),
    db.selectFrom("asset_isins").selectAll().where("asset_id", "in", ids).execute(),
    db.selectFrom("asset_mix").selectAll().where("asset_id", "in", ids).execute(),
    owned(db, ownerId)
      .classChoices()
      .select(["asset_class_choices.asset_id", "asset_class_choices.class"])
      .where("asset_class_choices.asset_id", "in", ids)
      .execute(),
  ]);

  for (const { id, type } of assets) {
    let countries: Holding["countries"] = weights.filter((w) => w.asset_id === id);
    let countrySource: CountrySource | null = type === "etf" ? "published" : "derived";
    if (countries.length === 0) {
      countries = null;
      countrySource = null;
      if (type === "stock" || type === "bond") {
        for (const i of isins) {
          const country = i.asset_id === id ? countryOfIsin(i.isin) : null;
          if (country) {
            countries = [{ country, percent: "100" }];
            countrySource = "derived";
            break;
          }
        }
      }
    }
    const mix = mixes
      .filter((m) => m.asset_id === id)
      .map((m) => ({ class: m.class, percent: m.percent }));
    const choice = choices.find((c) => c.asset_id === id)?.class ?? null;
    out.set(id, {
      countries,
      countrySource,
      mix,
      choice,
      classes: classWeights(type, mix, choice),
    });
  }
  return out;
}

/** Breakdown of the value of one portfolio or of all (domain.md "Allocation"). */
export async function allocationOf(db: Db, ownerId: number, portfolioId: number | null) {
  const everything = await ownerMovements(db, ownerId);
  const rows =
    portfolioId === null ? everything : everything.filter((r) => r.portfolio_id === portfolioId);
  const today = romeDate(new Date());
  const valued = (await valuePositions(db, ownerId, rows, everything, today)).filter(
    (v) => v.valuation.value !== "0",
  );
  const profiles = await assetProfiles(
    db,
    ownerId,
    valued.map((v) => v.asset),
  );

  const a = allocation(
    valued.map((v) => ({
      key: String(v.asset.id),
      type: v.asset.type,
      currency: v.asset.currency,
      value: v.valuation.value,
      countries: profiles.get(v.asset.id)?.countries ?? null,
      classes: profiles.get(v.asset.id)?.classes ?? null,
    })),
  );
  const assetOf = new Map(valued.map((v) => [String(v.asset.id), v.asset]));
  return {
    total: a.total,
    byClass: [...a.class],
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

/** What one security is made of, for its page (domain.md "Allocation"); percentages of its value. */
export async function compositionOf(
  db: Db,
  ownerId: number,
  asset: { readonly id: number; readonly type: AssetType },
) {
  const profile = (await assetProfiles(db, ownerId, [asset])).get(asset.id) as AssetProfile;
  const [profileRow, sectorRows] = await Promise.all([
    db
      .selectFrom("asset_profiles")
      .select("as_of")
      .where("asset_id", "=", asset.id)
      .executeTakeFirst(),
    db.selectFrom("asset_sectors").selectAll().where("asset_id", "=", asset.id).execute(),
  ]);
  // One holding worth 100: each group's value is its percentage.
  const split = allocation([
    {
      key: "x",
      type: asset.type,
      currency: "EUR",
      value: "100",
      countries: profile.countries,
      classes: profile.classes,
    },
  ]);
  const classSource = profile.choice
    ? ("choice" as const)
    : asset.type !== "etf"
      ? ("type" as const)
      : profile.classes
        ? ("published" as const)
        : null;
  const areas =
    profile.countrySource === null || asset.type === "etc_etn" || asset.type === "crypto"
      ? []
      : split.area.map((a) => ({
          key: a.key,
          percent: a.value,
          countries: a.countries.map((c) => ({ key: c.key, percent: c.value })),
        }));
  return {
    asOf: profileRow?.as_of ?? null,
    choice: profile.choice,
    classSource,
    // With a source every part has a class: never unassigned.
    classes: split.class.flatMap((c) =>
      c.key === "unassigned" ? [] : [{ key: c.key, percent: c.value }],
    ),
    countrySource: areas.length > 0 ? profile.countrySource : null,
    areas,
    sectors: percentSplit(sectorRows.map((r) => ({ key: r.sector, percent: r.percent }))) ?? [],
    /** Asked to the source at least once: an empty card then means it publishes nothing. */
    asked: profileRow !== undefined,
  };
}
